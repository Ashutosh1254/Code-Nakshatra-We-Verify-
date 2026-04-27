/**
 * LLM Service — We Verify Startup Validation Engine
 *
 * Supports both OpenRouter and NVIDIA NIM (OpenAI-compatible APIs).
 * Automatically detects the provider based on API key prefix.
 *
 * Prompt functions:
 *   1. extractKeywords — pull keywords from idea
 *   2. runMarketResearch — market demand & trend analysis
 *   3. runCompetitorIntel — competitor identification & mapping
 *   4. synthesizeReport — scoring + verdict + next steps
 */
const axios = require('axios');

// API endpoints
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

function getConfig() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  let model = process.env.OPENROUTER_MODEL || 'meta/llama-3.1-70b-instruct';
  let url = OPENROUTER_URL;

  // Detect provider based on API key prefix
  if (apiKey && apiKey.startsWith('nvapi-')) {
    url = NVIDIA_URL;
    // Convert OpenRouter model names to NVIDIA format if needed
    if (model.includes('meta-llama/')) {
      model = model.replace('meta-llama/', 'meta/').replace(':nitro', '');
    }
  }

  return { apiKey, model, url };
}

// ═══════ Core LLM call with retry ═══════
async function callLLM(prompt, { retries = 2, temperature = 0.3 } = {}) {
  const { apiKey, model, url } = getConfig();
  if (!apiKey) return JSON.stringify({ error: 'LLM_NOT_CONFIGURED', message: 'Set OPENROUTER_API_KEY in .env' });

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const { data } = await axios.post(url, {
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature,
        max_tokens: 4096
      }, {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://we-verify.app',
          'X-Title': 'We Verify'
        },
        timeout: 120000
      });

      const text = data.choices?.[0]?.message?.content;
      if (text && text.trim().length > 5) return text;
    } catch (err) {
      const msg = err.response?.data?.error?.message || err.message || '';
      console.error(`LLM attempt ${attempt + 1} failed:`, msg.substring(0, 150));
      if (msg.includes('429') || msg.includes('rate') || msg.includes('quota')) {
        const waitSec = 10 + attempt * 5;
        console.log(`  ⏳ Rate limited — waiting ${waitSec}s...`);
        await new Promise(r => setTimeout(r, waitSec * 1000));
        continue;
      }
      if (attempt === retries) return JSON.stringify({ error: 'LLM_FAILED', message: msg.substring(0, 200) });
      await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  return JSON.stringify({ error: 'LLM_EXHAUSTED', message: 'All retry attempts failed' });
}

// ═══════ Parse JSON from LLM response — 4 fallback strategies ═══════
function parseJSON(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { }
  const cbMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (cbMatch) try { return JSON.parse(cbMatch[1]); } catch { }
  const bs = raw.indexOf('{'), be = raw.lastIndexOf('}');
  if (bs !== -1 && be > bs) try { return JSON.parse(raw.substring(bs, be + 1)); } catch { }
  const as = raw.indexOf('['), ae = raw.lastIndexOf(']');
  if (as !== -1 && ae > as) try { return JSON.parse(raw.substring(as, ae + 1)); } catch { }
  return null;
}

// ═══════ Extract keywords / entities from the idea ═══════
async function extractKeywords(title, summary) {
  const prompt = `Extract 3-6 search keywords from this startup idea. Return ONLY a JSON array of strings, nothing else.

IDEA TITLE: ${title}
SUMMARY: ${summary}

Return ONLY: ["keyword1", "keyword2", "keyword3"]`;

  const result = await callLLM(prompt, { temperature: 0.1 });
  const parsed = parseJSON(result);
  if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  return title.split(/\s+/).filter(w => w.length > 3).slice(0, 5);
}

// ═══════ MARKET RESEARCH AGENT PROMPT ═══════
async function runMarketResearch(idea, keywords, scrapedContext = '') {
  const hasWebData = scrapedContext && scrapedContext.trim().length > 50;
  const year = new Date().getFullYear();

  const prompt = `You are a senior market research analyst conducting a REAL-TIME market analysis in ${year}. Analyze the market opportunity for this startup idea.

STARTUP IDEA:
Title: ${idea.title}
Summary: ${idea.summary}
Target Market: ${idea.targetMarket || 'Not specified'}
Business Model: ${idea.businessModel || 'Not specified'}
Keywords: ${keywords.join(', ')}

${hasWebData ? `═══ REAL-TIME WEB RESEARCH DATA (${year}) ═══
The following data was retrieved from LIVE web searches just now. You MUST use this data as your PRIMARY evidence source. Quote specific facts, numbers, and URLs from this data.
${scrapedContext}
═══ END WEB RESEARCH DATA ═══

IMPORTANT: Base your analysis PRIMARILY on the web research data above. Every "evidence" entry MUST reference a specific source from the web data. Do NOT fabricate sources.` : `NOTE: No real-time web data was available for this query. Base your analysis on your training knowledge but clearly mark all evidence as "confidence": "low" since it is not from live data. Be transparent about this limitation.`}

Analyze demand signals, growth trends, and market sizing context. Be realistic and data-driven.

Return ONLY valid JSON (no markdown, no explanation, just the JSON object):
{
  "demandScore": 0-100,
  "demandRationale": "1-2 sentence explanation referencing specific data points",
  "trendDirection": "growing | stable | declining",
  "searchInterest": "high | medium | low",
  "estimatedTAM": "rough TAM estimate citing source",
  "seasonality": "any seasonal patterns or 'none detected'",
  "macroIndicators": ["indicator 1 with source", "indicator 2 with source"],
  "demandSignals": ["signal 1 — SOURCE: url/name", "signal 2 — SOURCE: url/name", "signal 3 — SOURCE: url/name"],
  "risks": ["market risk 1", "market risk 2"],
  "dataSourceUsed": "${hasWebData ? 'real-time-web' : 'training-data-only'}",
  "evidence": [
    {"fact": "specific finding from web data", "source": "exact URL or source name from web data", "confidence": "high|medium|low"}
  ]
}`;

  console.log(`  📊 Market prompt: ${hasWebData ? '✅ WITH web data (' + scrapedContext.length + ' chars)' : '⚠️ NO web data — LLM-only mode'}`);
  const result = await callLLM(prompt, { temperature: 0.2 });
  console.log('  🧠 Market LLM response length:', result?.length || 0);
  const parsed = parseJSON(result);
  if (!parsed) {
    console.log('  ❌ Market LLM parseJSON returned null. Raw:', result?.substring(0, 300));
  } else {
    console.log(`  ✅ Market LLM parsed — demandScore: ${parsed.demandScore}, dataSource: ${parsed.dataSourceUsed || 'unknown'}`);
  }
  return parsed || {
    demandScore: 50,
    demandRationale: 'Unable to fully assess market demand',
    trendDirection: 'stable',
    searchInterest: 'medium',
    estimatedTAM: 'Insufficient data',
    demandSignals: [],
    risks: ['Insufficient data for full analysis'],
    evidence: [],
    dataSourceUsed: 'fallback'
  };
}

// ═══════ COMPETITOR INTELLIGENCE AGENT PROMPT ═══════
async function runCompetitorIntel(idea, keywords, scrapedContext = '') {
  const hasWebData = scrapedContext && scrapedContext.trim().length > 50;
  const year = new Date().getFullYear();

  const prompt = `You are a competitive intelligence analyst conducting REAL-TIME competitor research in ${year}. Identify and analyze the top competitors for this startup idea.

STARTUP IDEA:
Title: ${idea.title}
Summary: ${idea.summary}
Target Market: ${idea.targetMarket || 'Not specified'}
Business Model: ${idea.businessModel || 'Not specified'}
Keywords: ${keywords.join(', ')}

${hasWebData ? `═══ REAL-TIME WEB RESEARCH DATA (${year}) ═══
The following competitor data was retrieved from LIVE web searches just now. You MUST reference these sources when identifying competitors. Extract real company names, URLs, and details from this data.
${scrapedContext}
═══ END WEB RESEARCH DATA ═══

IMPORTANT: Identify competitors PRIMARILY from the web research data above. Use real company names and real URLs found in the data. Do NOT fabricate competitor names or URLs.` : `NOTE: No real-time web data was available. Use your training knowledge but clearly mark all evidence as "confidence": "low". Be transparent that competitor data may be outdated.`}

Identify real competitors with real names and URLs. Be specific and data-driven.

Return ONLY valid JSON (no markdown, no explanation, just the JSON object):
{
  "competitionLevel": "intense | moderate | low | blue-ocean",
  "competitionRationale": "1-2 sentence explanation citing web sources",
  "competitors": [
    {
      "name": "Company Name (from web data)",
      "url": "https://... (real URL from web data)",
      "description": "What they do (1 line)",
      "pricing": "pricing model / range",
      "features": ["feature 1", "feature 2", "feature 3"],
      "strengths": ["strength 1", "strength 2"],
      "weaknesses": ["weakness 1", "weakness 2"],
      "estimatedTraction": "user count, revenue, or funding if known",
      "threatLevel": "high | medium | low"
    }
  ],
  "marketGaps": ["gap 1 this idea could fill", "gap 2"],
  "differentiationOpportunities": ["opportunity 1", "opportunity 2"],
  "dataSourceUsed": "${hasWebData ? 'real-time-web' : 'training-data-only'}",
  "evidence": [
    {"fact": "specific competitive finding", "source": "exact URL or source name", "confidence": "high|medium|low"}
  ]
}`;

  console.log(`  🏢 Competitor prompt: ${hasWebData ? '✅ WITH web data (' + scrapedContext.length + ' chars)' : '⚠️ NO web data — LLM-only mode'}`);
  const result = await callLLM(prompt, { temperature: 0.2 });
  console.log('  🧠 Competitor LLM response length:', result?.length || 0);
  const parsed = parseJSON(result);
  if (!parsed) {
    console.log('  ❌ Competitor LLM parseJSON returned null. Raw:', result?.substring(0, 300));
  } else {
    console.log(`  ✅ Competitor LLM parsed — level: ${parsed.competitionLevel}, rivals: ${parsed.competitors?.length || 0}, dataSource: ${parsed.dataSourceUsed || 'unknown'}`);
  }
  return parsed || {
    competitionLevel: 'moderate',
    competitionRationale: 'Unable to fully assess competitive landscape',
    competitors: [],
    marketGaps: [],
    differentiationOpportunities: [],
    evidence: [],
    dataSourceUsed: 'fallback'
  };
}

// ═══════ SYNTHESIZER: SCORES + VERDICT + REPORT ═══════
async function synthesizeReport(idea, marketData, competitorData) {
  const prompt = `You are a senior startup consultant synthesizing a validation report. Be rigorous and honest.

STARTUP IDEA:
Title: ${idea.title}
Summary: ${idea.summary}
Target Market: ${idea.targetMarket || 'Not specified'}
Business Model: ${idea.businessModel || 'Not specified'}

MARKET RESEARCH DATA:
${JSON.stringify(marketData, null, 2)}

COMPETITOR INTELLIGENCE DATA:
${JSON.stringify(competitorData, null, 2)}

SCORING RUBRIC:
- Market Viability (0-100): Is there real demand? Growing market? Clear TAM?
- Customer Clarity (0-100): Is the target customer well-defined? Are pain points validated?
- Competition Intensity (0-100): How well-positioned is this idea? Higher = BETTER position (less crowded or strong differentiation)
- Risk (0-100): Overall risk assessment. Higher score = LOWER risk = safer bet

VERDICT RULES:
- VALIDATE: Average score >= 65 AND no single score below 40
- REWORK: Average score 40-64 OR exactly one score below 40
- DO NOT BUILD: Average score < 40 OR two+ scores below 30

Return ONLY valid JSON (no markdown, no explanation):
{
  "verdict": "VALIDATE | REWORK | DO NOT BUILD",
  "verdictExplanation": "2-3 sentence summary of why this verdict",
  "scores": {
    "marketViability": { "score": 0-100, "rationale": "1-line reason" },
    "customerClarity": { "score": 0-100, "rationale": "1-line reason" },
    "competitionIntensity": { "score": 0-100, "rationale": "1-line reason" },
    "risk": { "score": 0-100, "rationale": "1-line reason" }
  },
  "topEvidence": [
    "Key evidence bullet 1",
    "Key evidence bullet 2",
    "Key evidence bullet 3",
    "Key evidence bullet 4",
    "Key evidence bullet 5"
  ],
  "topCompetitors": [
    { "name": "Name", "url": "url", "threat": "high|medium|low" }
  ],
  "nextSteps": [
    { "action": "Specific action step 1", "why": "Brief reason", "timeframe": "1 week" },
    { "action": "Specific action step 2", "why": "Brief reason", "timeframe": "2 weeks" },
    { "action": "Specific action step 3", "why": "Brief reason", "timeframe": "1 month" }
  ],
  "executiveSummary": "3-4 sentence consultant-style summary paragraph"
}`;

  const result = await callLLM(prompt, { temperature: 0.3 });
  console.log('  🧠 Synthesizer LLM response length:', result?.length || 0);
  console.log('  🧠 First 200 chars:', result?.substring(0, 200) || 'null');
  const parsed = parseJSON(result);
  if (!parsed) {
    console.log('  ❌ Synthesizer LLM parseJSON returned null');
  } else {
    console.log('  ✅ Synthesizer LLM parsed successfully, verdict:', parsed.verdict);
  }
  return parsed || {
    verdict: 'REWORK',
    verdictExplanation: 'Insufficient data to make a confident assessment.',
    scores: {
      marketViability: { score: 50, rationale: 'Insufficient data' },
      customerClarity: { score: 50, rationale: 'Insufficient data' },
      competitionIntensity: { score: 50, rationale: 'Insufficient data' },
      risk: { score: 50, rationale: 'Insufficient data' }
    },
    topEvidence: ['Analysis limited due to insufficient data'],
    topCompetitors: [],
    nextSteps: [{ action: 'Provide more detail about your idea', why: 'Better input leads to better analysis', timeframe: 'Now' }],
    executiveSummary: 'Analysis could not be fully completed. Please provide more detail.'
  };
}

module.exports = {
  callLLM, parseJSON,
  extractKeywords, runMarketResearch, runCompetitorIntel, synthesizeReport
};
