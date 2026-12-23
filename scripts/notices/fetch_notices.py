"""同步学院与教务通知，保留归档标识、官网原文及 AI 分类。"""

import argparse
import itertools
import json
import os
import re
from datetime import date, datetime, timedelta, timezone

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from classify_notices import classify_pending

ARCHIVE = "https://news.swjtu.zip"
OFFICIAL_URL = re.compile(r"https?://(?:[a-z0-9-]+\.)*swjtu\.edu\.cn/[^\s\\]+")
PAGE_SIZE = 100
ACADEMIC_SITES = {"bksy": "bksy", "jwc": "bksy", "gsnews": "gsnews", "news": "news"}
SOURCE_CODE = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
NOTICE_WORDS = re.compile(r"通知|公告|公示|通告")
NOTICE_FEED = re.compile(r"(?:^|[:/])(?:notice|tzgg|xytz|tz|gg)(?:[/?.]|$)", re.IGNORECASE)
DB_ENV = ("SUPABASE_URL", "SUPABASE_ANON_KEY", "CRAWLER_EMAIL", "CRAWLER_PASSWORD")


class Archive:
    def __init__(self, session):
        self.session = session
        self.headers = {"Accept": "application/json, text/event-stream"}
        self.ids = itertools.count(1)
        capabilities = self.request("initialize", {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "huoshui-notices", "version": "1.0.0"},
        })
        self.headers["MCP-Protocol-Version"] = capabilities["protocolVersion"]
        self.request("notifications/initialized", notification=True)

    def request(self, method, params=None, *, notification=False):
        message = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            message["params"] = params
        if not notification:
            message["id"] = next(self.ids)
        with self.session.post(f"{ARCHIVE}/mcp", json=message, headers=self.headers, timeout=30, stream=True) as response:
            response.raise_for_status()
            if session_id := response.headers.get("Mcp-Session-Id"):
                self.headers["Mcp-Session-Id"] = session_id
            if notification:
                return None
            if "text/event-stream" in response.headers.get("Content-Type", ""):
                reply = None
                for line in response.iter_lines():
                    if line.startswith(b"data:"):
                        event = json.loads(line[5:])
                        if event.get("id") == message["id"]:
                            reply = event
                            break
            else:
                reply = response.json()
        if not reply or reply.get("error") or "result" not in reply:
            raise RuntimeError(f"归档接口调用失败：{method}")
        return reply["result"]

    def tool(self, name, arguments=None):
        result = self.request("tools/call", {"name": name, "arguments": arguments or {}})
        if result.get("isError"):
            raise RuntimeError(f"归档站报告错误：{name}")
        if "structuredContent" in result:
            return result["structuredContent"]
        return json.loads(next(item["text"] for item in result["content"] if item["type"] == "text"))


def sources_from_feeds(feeds):
    sites = {}
    sources = {}
    for feed in feeds:
        site, name = feed["site_id"], feed["site_name"].strip()
        is_college = (feed["category"] in {"college", "school"} and name.endswith("学院")) or site == "sie"
        if site not in ACADEMIC_SITES and not is_college:
            continue
        code = ACADEMIC_SITES.get(site, site)
        if not SOURCE_CODE.fullmatch(code) or code == "all" or not 1 <= len(name) <= 100:
            raise ValueError(f"无效的通知来源：{site}")
        sites[site] = code
        sources[code] = {"code": code, "name": "本科生院" if code == "bksy" else name}
    if not sources:
        raise RuntimeError("归档接口未返回学院或教务来源")
    return sites, list(sources.values())


def to_notice(article, sites):
    source = sites.get(article["site_id"])
    if not source:
        return None
    title = article["title"].strip()
    if not (NOTICE_WORDS.search(title) or NOTICE_WORDS.search(article.get("type") or "")
            or NOTICE_FEED.search(article.get("feed_id") or "")):
        return None
    article_id = article["id"]
    if type(article_id) is not int or article_id < 1 or not 1 <= len(title) <= 500:
        raise ValueError(f"无效的归档通知：{article_id!r}")
    published_at = article.get("published_at")
    if not published_at:
        return None
    published_on = date.fromisoformat(published_at[:10]).isoformat()
    original = (article.get("canonical_url") or "").strip()
    return {"url": f"{ARCHIVE}/article/{article_id}", "title": title,
            "original_url": original if OFFICIAL_URL.fullmatch(original) else None,
            "published_on": published_on, "source_code": source}


def collect(archive, since, sections=None):
    sites, sources = sources_from_feeds(archive.tool("list_feeds")["feeds"])
    notices = {}
    for page in itertools.count(1):
        result = archive.tool("query_articles", {"from": since, "page": page, "page_size": PAGE_SIZE})
        if result["page"] != page or result["page_size"] < 1:
            raise RuntimeError("归档接口返回了错误的页码")
        for article in result["articles"]:
            notice = to_notice(article, sites)
            if notice:
                notices[notice["url"]] = notice
                if sections is not None:
                    sections[notice["url"]] = (article.get("type") or "")[:100]
        if page * result["page_size"] >= result["total"]:
            return sources, list(reversed(notices.values()))
        if not result["articles"]:
            raise RuntimeError("归档接口在最后一页之前返回了空页")


class Supabase:
    def __init__(self, url, key):
        self.url = url.rstrip("/")
        self.session = requests.Session()
        self.session.headers["apikey"] = key

    def login(self, email, password):
        response = self.session.post(f"{self.url}/auth/v1/token", params={"grant_type": "password"},
                                     json={"email": email, "password": password}, timeout=20)
        if response.status_code != 200:
            raise RuntimeError(f"爬虫账号登录失败（HTTP {response.status_code}），请检查 CRAWLER_EMAIL / CRAWLER_PASSWORD")
        self.session.headers["Authorization"] = f"Bearer {response.json()['access_token']}"

    def existing(self, since):
        found = {}
        for offset in itertools.count(0, 1000):
            response = self.session.get(f"{self.url}/rest/v1/campus_notices", timeout=30, params={
                "select": "url,title,published_on,source_code,original_url,category",
                "published_on": f"gte.{since}",
                "order": "id", "limit": 1000, "offset": offset,
            })
            response.raise_for_status()
            rows = response.json()
            found.update((row["url"], row) for row in rows)
            if len(rows) < 1000:
                return found

    def pending(self):
        response = self.session.get(f"{self.url}/rest/v1/campus_notices", timeout=30, params={
            "select": "id,url,title,notice_sources(name)", "category": "is.null",
            "order": "id.desc", "limit": 500,
        })
        response.raise_for_status()
        return response.json()

    def save_categories(self, labels):
        for category in set(labels.values()):
            ids = ",".join(str(key) for key, value in labels.items() if value == category)
            response = self.session.patch(f"{self.url}/rest/v1/campus_notices", timeout=30,
                                          params={"id": f"in.({ids})", "category": "is.null"},
                                          json={"category": category})
            response.raise_for_status()

    def upsert(self, table, conflict, rows):
        for start in range(0, len(rows), 100):
            response = self.session.post(
                f"{self.url}/rest/v1/{table}", params={"on_conflict": conflict}, timeout=30,
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"}, json=rows[start:start + 100],
            )
            response.raise_for_status()


def changed_rows(notices, existing):
    updated_at = datetime.now(timezone.utc).isoformat()
    for row in notices:
        old = existing.get(row["url"], {})
        unchanged = all(old.get(key) == row[key] for key in ("title", "source_code"))
        candidate = dict(row, original_url=row["original_url"] or old.get("original_url"),
                         category=old.get("category") if unchanged else None)
        if candidate != old:
            yield dict(candidate, updated_at=updated_at)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=7, help="同步最近 N 天（含今天），默认 7 天")
    parser.add_argument("--dry-run", action="store_true", help="只读取归档接口")
    parser.add_argument("--save", help="将来源目录和通知样本保存为 JSON")
    args = parser.parse_args(argv)
    if not 1 <= args.days <= 365:
        parser.error("--days 必须在 1 到 365 之间")
    if not args.dry_run:
        missing = [name for name in DB_ENV if not os.environ.get(name)]
        if missing:
            parser.error(f"缺少环境变量：{', '.join(missing)}")
    today = datetime.now(timezone(timedelta(hours=8))).date()
    since = (today - timedelta(days=args.days - 1)).isoformat()
    with requests.Session() as session:
        retry = Retry(total=3, backoff_factor=1, status_forcelist=(429, 502, 503, 504), allowed_methods={"POST"})
        session.mount(ARCHIVE, HTTPAdapter(max_retries=retry))
        sections = {}
        sources, notices = collect(Archive(session), since, sections)
    print(f"{since} 起共有 {len(notices)} 条相关通知，来源目录含 {len(sources)} 个单位")
    if args.save:
        with open(args.save, "w", encoding="utf-8") as output:
            json.dump({"sources": sources, "notices": notices}, output, ensure_ascii=False, indent=2)
    if args.dry_run:
        return 0
    db = Supabase(os.environ["SUPABASE_URL"], os.environ["SUPABASE_ANON_KEY"])
    db.login(os.environ["CRAWLER_EMAIL"], os.environ["CRAWLER_PASSWORD"])
    existing = db.existing(since)
    changes = list(changed_rows(notices, existing))
    db.upsert("notice_sources", "code", sources)
    db.upsert("campus_notices", "url", changes)
    print(f"写入 {len(changes)} 条新增或变更的通知")
    missing_links = sum(not row["original_url"] for row in notices)
    print(f"本次采集缺少官网地址 {missing_links} 条")
    key = os.environ.get("DEEPSEEK_API_KEY")
    classified = classify_pending(db, key, sections)
    if summary_path := os.environ.get("GITHUB_STEP_SUMMARY"):
        status = f"本轮分类 {classified} 条" if key else "未读取到 DEEPSEEK_API_KEY，待分类通知将自动重试"
        with open(summary_path, "a", encoding="utf-8") as summary:
            summary.write(f"### 教务通知同步\n\n{since} 起采集 {len(notices)} 条，"
                          f"其中缺少官网地址 {missing_links} 条。新增或更新 {len(changes)} 条。\n\n{status}。\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
