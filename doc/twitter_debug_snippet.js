// 1. Open Twitter (x.com) and log in.
// 2. Press F12 (or Right Click -> Inspect) to open Developer Tools.
// 3. Click "Console" tab.
// 4. Paste this entire code and press Enter.
// 5. Copy the output and send it to me!

(function() {
    console.log("--- START TWITTER DOM ANALYSIS ---");
    
    // 1. Find Tweet Container
    const tweets = document.querySelectorAll('article[data-testid="tweet"]');
    console.log(`Found ${tweets.length} tweets with data-testid="tweet".`);

    if (tweets.length === 0) {
        console.log("⚠️ No tweets found! Trying generic 'article' tag...");
        const articles = document.querySelectorAll('article');
        console.log(`Found ${articles.length} generic articles.`);
        if (articles.length > 0) {
            analyzeTweet(articles[0]);
        }
    } else {
        // Analyze the first tweet
        console.log("Analyzing the first tweet structure...");
        analyzeTweet(tweets[0]);
    }

    function analyzeTweet(element) {
        // Helper to find elements by testid within this tweet
        const find = (id) => element.querySelector(`[data-testid="${id}"]`);
        
        const user = find("User-Name");
        const text = find("tweetText");
        const photo = find("tweetPhoto");
        const video = find("videoPlayer");
        const likeBtn = find("like");
        const replyBtn = find("reply");
        const actionBar = element.querySelector('div[role="group"]');

        console.log("--- SELECTOR CHECK ---");
        console.log(`User Name (data-testid="User-Name"): ${user ? "✅ Found" : "❌ NOT FOUND"}`);
        console.log(`Tweet Text (data-testid="tweetText"): ${text ? "✅ Found" : "❌ NOT FOUND"}`);
        console.log(`Like Button (data-testid="like"): ${likeBtn ? "✅ Found" : "❌ NOT FOUND"}`);
        console.log(`Action Bar (div[role="group"]): ${actionBar ? "✅ Found" : "❌ NOT FOUND"}`);
        
        if (text) console.log(`Sample Text: "${text.innerText.substring(0, 50)}..."`);
        
        console.log("--- DETAILED STRUCTURE (data-testid) ---");
        // Print all data-testids in the tree
        function printTestIds(el, depth=0) {
            const indent = "  ".repeat(depth);
            const testId = el.getAttribute('data-testid');
            if (testId) {
                console.log(`${indent}${testId} (${el.tagName})`);
            }
            Array.from(el.children).forEach(c => printTestIds(c, depth+1));
        }
        printTestIds(element);
    }
    
    console.log("--- END ANALYSIS ---");
})();
