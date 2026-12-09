import unittest
from unittest.mock import patch
from backend.ai_services import analyze_complaint, chatbot_reply, translate_text

@patch("backend.ai_services.GEMINI_API_KEY", "")
class DemoFallbackTests(unittest.TestCase):
    def test_analysis_returns_required_fields(self):
        result = analyze_complaint('The item arrived broken and late', 'Damaged Item')
        for key in ('summary', 'primary_issue', 'secondary_issues', 'sentiment', 'emotion', 'recommended_action', 'customer_reply', 'ai_mode'):
            self.assertIn(key, result)

    def test_chatbot_has_demo_response(self):
        result = chatbot_reply('I received a damaged product')
        self.assertTrue(result['reply'])
        self.assertIn('mode', result)

    def test_translation_fallback_is_explicit(self):
        result = translate_text('hello', 'en')
        self.assertEqual(result['translated_text'], 'hello')
        self.assertIn('Demo fallback', result['mode'])

if __name__ == '__main__':
    unittest.main()
