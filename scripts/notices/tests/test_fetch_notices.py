import json
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_notices as notices


def feed(site, name, category):
    return {"site_id": site, "site_name": name, "category": category}


def article(article_id, site, title, **extra):
    return {"id": article_id, "site_id": site, "title": title, "published_at": "2026-12-06 12:00:00", **extra}


class ArchiveTest(unittest.TestCase):
    def test_session_negotiates_protocol_and_reads_matching_sse_result(self):
        def response(payload=None, headers=None, lines=()):
            result = MagicMock(headers=headers or {})
            result.__enter__.return_value = result
            result.json.return_value = payload
            result.iter_lines.return_value = lines
            return result

        session = Mock()
        session.post.side_effect = [
            response({"jsonrpc": "2.0", "id": 1, "result": {"protocolVersion": "2025-03-26"}},
                     {"Mcp-Session-Id": "session"}),
            response(),
            response(headers={"Content-Type": "text/event-stream"}, lines=[
                b": keepalive",
                b'data: {"jsonrpc":"2.0","method":"notifications/message"}',
                b'data:' + json.dumps({"id": 2, "result": {"structuredContent": {"feeds": []}}}).encode(),
            ]),
        ]
        archive = notices.Archive(session)
        self.assertEqual(archive.tool("list_feeds"), {"feeds": []})
        self.assertEqual(session.post.call_args.kwargs["json"]["params"]["name"], "list_feeds")
        self.assertEqual(archive.headers["Mcp-Session-Id"], "session")

    def test_source_labels_merge_the_two_undergraduate_office_sites(self):
        sites, sources = notices.sources_from_feeds([
            feed("scai", "计算机与人工智能学院", "college"),
            feed("sie", "国际教育学院", "unit"),
            feed("bksy", "本科生院", "admin"),
            feed("jwc", "本科生院", "admin"),
            feed("gsnews", "研究生院", "admin"),
            feed("ai", "人工智能研究院", "college"),
        ])
        self.assertEqual(sites, {"scai": "scai", "sie": "sie", "bksy": "bksy", "jwc": "bksy", "gsnews": "gsnews"})
        self.assertEqual([row["code"] for row in sources], ["scai", "sie", "bksy", "gsnews"])

    def test_notice_selection_uses_title_type_and_feed_not_body_or_source_alias(self):
        sites = {"scai": "scai", "jwc": "bksy"}
        exam = article(123, "scai", "课程期末考试通知", type="本科生教育", source="作者署名")
        self.assertEqual(notices.to_notice(exam, sites), {
            "original_url": None,
            "url": "https://news.swjtu.zip/article/123", "title": "课程期末考试通知",
            "published_on": "2026-12-06", "source_code": "scai",
        })
        self.assertEqual(notices.to_notice(article(124, "jwc", "辅修报名安排", feed_id="jwc:tzgg/qb"), sites)["source_code"], "bksy")
        self.assertIsNotNone(notices.to_notice(article(125, "scai", "报名安排", type="通知公告"), sites))
        self.assertIsNone(notices.to_notice(article(126, "scai", "讲座圆满举办", type="新闻"), sites))
        self.assertIsNone(notices.to_notice(article(127, "hospital", "开诊通知"), sites))

    def test_collect_paginates_and_deduplicates_archive_ids(self):
        repeated = article(10, "scai", "考试通知")
        archive = Mock()
        archive.tool.side_effect = [
            {"feeds": [feed("scai", "计算机与人工智能学院", "college")]},
            {"page": 1, "page_size": 2, "total": 3, "articles": [repeated, article(9, "scai", "新闻")]},
            {"page": 2, "page_size": 2, "total": 3, "articles": [repeated]},
        ]
        sources, items = notices.collect(archive, "2026-12-01")
        self.assertEqual(len(sources), 1)
        self.assertEqual(len(items), 1)
        self.assertEqual(archive.tool.call_args.args, (
            "query_articles", {"from": "2026-12-01", "page": 2, "page_size": 100},
        ))
