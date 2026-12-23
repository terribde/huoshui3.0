import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import classify_notices as ai
import fetch_notices as fetch


def notice(link):
    return fetch.to_notice({"id": 5, "title": "缓考通知", "site_id": "jwc",
                            "published_at": "2026-12-23", "canonical_url": link}, {"jwc": "bksy"})


class NoticeSyncTest(unittest.TestCase):
    def test_source_url(self):
        url = "https://scai.swjtu.edu.cn/web/page-newsDetail.html?nid=abc&from=home"
        self.assertEqual(notice(url)["original_url"], url)
        for link in (None, "javascript:void(0)", "https://news.swjtu.zip/article/5",
                     "https://swjtu.edu.cn.example.com/x", "https://swjtu.edu.cn@evil.com/x"):
            self.assertIsNone(notice(link)["original_url"])

    def test_no_reclassification_for_url_change_or_repeat_sync(self):
        row = notice("http://jwc.swjtu.edu.cn/info/064.htm")
        old = {row["url"]: dict(row, category="考试")}
        self.assertEqual(list(fetch.changed_rows([row, notice(None)], old)), [])
        fixed = dict(row, original_url="https://jwc.swjtu.edu.cn/info/064.htm")
        self.assertEqual(next(fetch.changed_rows([fixed], old))["category"], "考试")
        self.assertIsNone(next(fetch.changed_rows([dict(row, title="考研通知")], old))["category"])

    @patch.object(ai.requests, "post")
    def test_validate_whole_response(self, post):
        batch = [{"id": 1}, {"id": 2}]
        def classify(results):
            content = json.dumps({"results": results})
            post.return_value.json.return_value = {"choices": [{"message": {"content": content}}]}
            return ai.classify_batch(batch, "mock")
        exam = {"id": 1, "category": "考试"}
        graduate = {"id": 2, "category": "考研"}
        self.assertEqual(classify([graduate, exam]), {1: "考试", 2: "考研"})
        for bad in ([exam], [exam, exam], [dict(exam, category="其他"), graduate],
                    [dict(exam, id=True), graduate], [exam, dict(graduate, id=3)]):
            with self.assertRaises(ValueError):
                classify(bad)

    @patch.object(ai, "print", create=True)
    @patch.object(ai, "classify_batch")
    def test_summary_count_excludes_existing_labels(self, classify, log):
        db = Mock()
        db.pending.return_value = []
        self.assertEqual(ai.classify_pending(db, "mock", {}), 0)
        classify.assert_not_called()
        db.pending.return_value = [{"id": 1, "url": "archive", "title": "缓考申请",
                                    "notice_sources": {"name": "本科生院"}}]
        classify.return_value = {1: "考试"}
        self.assertEqual(ai.classify_pending(db, "mock", {}), 1)
        db.save_categories.assert_called_once_with({1: "考试"})

    @patch.object(ai, "print", create=True)
    @patch.object(ai, "classify_batch")
    def test_first_failed_batch_stays_pending_and_next_is_saved(self, classify, log):
        db = Mock()
        db.pending.return_value = [{"id": i, "url": "archive", "title": "缓考申请",
                                    "notice_sources": {"name": "本科生院"}} for i in range(21)]
        ai.classify_pending(db, "", {})
        db.pending.assert_not_called()
        self.assertIn("DEEPSEEK_API_KEY", log.call_args.args[0])
        classify.side_effect = [ValueError(), {20: "考试"}]
        with self.assertRaises(RuntimeError):
            ai.classify_pending(db, "mock", {"archive": "考试安排"})
        db.save_categories.assert_called_once_with({20: "考试"})
        self.assertEqual(len(classify.call_args_list[0].args[0]), 20)
        self.assertEqual(classify.call_args.args[0], [
            {"id": 20, "title": "缓考申请", "source": "本科生院", "section": "考试安排"}])
