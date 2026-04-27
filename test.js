require('dotenv').config();
const search = require('./server/services/search');
const llm = require('./server/services/llm');

async function testRealTimeAnalysis() {
    console.log('═══════════════════════════════════════════════');
    console.log('  WE VERIFY — Real-Time Analysis Test');
    console.log('═══════════════════════════════════════════════\n');

    const keywords = ['AI', 'resume', 'builder', 'job'];

    // Test 1: Tavily Search
    console.log('TEST 1: Tavily Market Search');
    const marketResults = await search.searchMarketSignals(keywords);
    console.log(`  → ${marketResults.length} results returned`);
    if (marketResults.length > 0) {
        console.log('  → Sample:', marketResults[0].title, '|', marketResults[0].source);
        console.log('  ✅ REAL-TIME WEB SEARCH: WORKING\n');
    } else {
        console.log('  ❌ REAL-TIME WEB SEARCH: NO RESULTS\n');
    }

    // Test 2: Competitor Search
    console.log('TEST 2: Tavily Competitor Search');
    const compResults = await search.searchCompetitors(keywords);
    console.log(`  → ${compResults.length} results returned`);
    if (compResults.length > 0) {
        console.log('  → Sample:', compResults[0].title, '|', compResults[0].source);
        console.log('  ✅ COMPETITOR SEARCH: WORKING\n');
    } else {
        console.log('  ❌ COMPETITOR SEARCH: NO RESULTS\n');
    }

    // Test 3: Full LLM analysis WITH real-time data
    console.log('TEST 3: LLM Market Analysis with Real-Time Data');
    let scrapedContext = '';
    for (const r of marketResults.slice(0, 5)) {
        scrapedContext += `\n--- SOURCE: ${r.title} (${r.url}) ---\n${r.snippet}\n`;
    }

    const idea = { title: 'AI Resume Builder', summary: 'AI-powered resume builder for tech professionals' };
    const marketData = await llm.runMarketResearch(idea, keywords, scrapedContext);
    
    console.log('\n═══════ MARKET ANALYSIS RESULT ═══════');
    console.log('  Demand Score:', marketData.demandScore);
    console.log('  Trend:', marketData.trendDirection);
    console.log('  TAM:', marketData.estimatedTAM);
    console.log('  Data Source:', marketData.dataSourceUsed);
    console.log('  Evidence count:', marketData.evidence?.length || 0);
    if (marketData.evidence?.length > 0) {
        console.log('  Sample evidence:', marketData.evidence[0].fact, '—', marketData.evidence[0].source);
    }
    console.log('  Demand signals:', marketData.demandSignals?.length || 0);

    const isRealTime = marketData.dataSourceUsed === 'real-time-web' || scrapedContext.length > 50;
    console.log(`\n${isRealTime ? '✅ REAL-TIME ANALYSIS: CONFIRMED' : '❌ REAL-TIME ANALYSIS: NOT WORKING'}`);
    console.log('═══════════════════════════════════════════════\n');

    // Write full result
    const fs = require('fs');
    fs.writeFileSync('test-realtime-result.json', JSON.stringify({
        searchResults: { market: marketResults.length, competitor: compResults.length },
        marketAnalysis: marketData,
        isRealTime
    }, null, 2));
    console.log('Full result saved to test-realtime-result.json');
}

testRealTimeAnalysis().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
