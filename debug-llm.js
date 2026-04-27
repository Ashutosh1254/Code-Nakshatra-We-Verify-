/**
 * Debug script to test LLM responses
 */
require('dotenv').config();
const axios = require('axios');

const config = {
  apiKey: process.env.OPENROUTER_API_KEY,
  model: process.env.OPENROUTER_MODEL || 'meta/llama-3.1-70b-instruct',
  url: process.env.OPENROUTER_API_KEY?.startsWith('nvapi-')
    ? 'https://integrate.api.nvidia.com/v1/chat/completions'
    : 'https://openrouter.ai/api/v1/chat/completions'
};

function parseJSON(raw) {
  console.log('\n=== RAW LLM RESPONSE ===');
  console.log(raw);
  console.log('=== END RAW ===\n');

  if (!raw) {
    console.log('❌ parseJSON: Empty response');
    return null;
  }
  try { return JSON.parse(raw); } catch {
    console.log('❌ Direct JSON.parse failed');
  }
  const cbMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (cbMatch) {
    console.log('✅ Found code block, trying to parse...');
    try { return JSON.parse(cbMatch[1]); } catch {
      console.log('❌ Code block parse failed');
    }
  }
  const bs = raw.indexOf('{'), be = raw.lastIndexOf('}');
  if (bs !== -1 && be > bs) {
    console.log('✅ Found braces, trying to extract...');
    try { return JSON.parse(raw.substring(bs, be + 1)); } catch {
      console.log('❌ Brace extraction failed');
    }
  }
  const as = raw.indexOf('['), ae = raw.lastIndexOf(']');
  if (as !== -1 && ae > as) {
    console.log('✅ Found brackets, trying to extract...');
    try { return JSON.parse(raw.substring(as, ae + 1)); } catch {
      console.log('❌ Bracket extraction failed');
    }
  }
  console.log('❌ All parsing methods failed');
  return null;
}

async function testMarketResearch() {
  console.log('=== Testing Market Research Prompt ===');
  console.log('URL:', config.url);
  console.log('Model:', config.model);
  console.log('API Key:', config.apiKey.substring(0, 10) + '...');

  const prompt = `You are a senior market research analyst. Analyze the market opportunity for this startup idea.

STARTUP IDEA:
Title: AI Food Delivery App
Summary: An AI-powered food delivery app that predicts what you want to eat
Target Market: Urban professionals
Business Model: Subscription based
Keywords: Food, Delivery

WEB RESEARCH DATA (from real-time web search):

--- SOURCE: Food Delivery Market Trends (https://www.deliverect.com) ---
The global food delivery market is projected to reach $200 billion by 2025, with a CAGR of 12%. AI and machine learning are driving personalization in food recommendations.

Analyze demand signals, growth trends, and market sizing context. Be realistic and data-driven. Use the web research data as real evidence.

Return ONLY valid JSON (no markdown, no explanation, just the JSON object):
{
  "demandScore": 0-100,
  "demandRationale": "1-2 sentence explanation of demand score",
  "trendDirection": "growing | stable | declining",
  "searchInterest": "high | medium | low",
  "estimatedTAM": "rough TAM estimate with source reasoning",
  "seasonality": "any seasonal patterns or 'none detected'",
  "macroIndicators": ["indicator 1", "indicator 2"],
  "demandSignals": ["signal 1 with evidence", "signal 2 with evidence", "signal 3 with evidence"],
  "risks": ["market risk 1", "market risk 2"],
  "evidence": [
    {"fact": "specific finding", "source": "where this info comes from", "confidence": "high|medium|low"}
  ]
}`;

  try {
    const { data } = await axios.post(config.url, {
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      max_tokens: 2048
    }, {
      headers: {
        'Authorization': `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://we-verify.app',
        'X-Title': 'We Verify'
      },
      timeout: 60000
    });

    const text = data.choices?.[0]?.message?.content;
    console.log('\n=== LLM Response received, length:', text?.length || 0, '===');

    if (!text || text.trim().length < 10) {
      console.log('❌ Empty or too short response');
      return;
    }

    const parsed = parseJSON(text);
    if (parsed) {
      console.log('\n✅ Successfully parsed JSON:');
      console.log(JSON.stringify(parsed, null, 2));
    } else {
      console.log('\n❌ Failed to parse JSON');
    }
  } catch (err) {
    console.log('❌ API Error:', err.message);
    console.log('Response:', JSON.stringify(err.response?.data, null, 2));
  }
}

testMarketResearch().catch(console.error);