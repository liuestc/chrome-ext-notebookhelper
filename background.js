// Create context menu on installation
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "save-to-notebooklm",
      title: "Save to NotebookLM",
      contexts: ["page", "selection"]
    });
  });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "save-to-notebooklm") {
    // Inject script and trigger parse
    chrome.scripting.executeScript({
      target: {tabId: tab.id},
      files: ['lib/Readability.js', 'content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        console.error("Script injection failed: " + chrome.runtime.lastError.message);
        return;
      }
      
      // Send message to content script
      chrome.tabs.sendMessage(tab.id, {action: "parse"}, (response) => {
        if (response && response.success) {
          // Since we are in the background script, we can't easily write to clipboard directly 
          // without an offscreen document or focusing the window.
          // However, we can open the popup or show a notification.
          // BETTER APPROACH for Context Menu:
          // Send the data back to the content script to copy it to clipboard there!
          // The content script runs in the page context and can write to clipboard if focused (usually).
          
          // Let's update content.js to handle a "copy" action or just handle the copy there.
          // Actually, 'clipboardWrite' permission allows background to write? 
          // No, usually needs a document.
          
          // Let's ask content script to copy.
          chrome.tabs.sendMessage(tab.id, {
            action: "copyToClipboard", 
            data: formatMarkdown(response.data, tab.url)
          });
        }
      });
    });
  }
});

function formatMarkdown(article, url) {
  return `# ${article.title}\n\n` +
         `**By:** ${article.byline || 'Unknown'}\n` +
         `**Source:** ${url}\n\n` +
         `---\n\n` +
         `${article.textContent}\n`;
}

// Handle messages from Popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "fetchNotebooks") {
    fetchNotebooks()
      .then(notebooks => sendResponse({success: true, data: notebooks}))
      .catch(err => sendResponse({success: false, error: err.message}));
    return true; // Async response
  }
});

async function fetchNotebooks() {
  try {
    console.log("Starting Tab-Based Fetch...");

    // 1. Find existing Dashboard tab (Strict Matching)
    // We want the main list page, NOT a specific notebook page (which has no list).
    let tabs = await chrome.tabs.query({url: "https://notebooklm.google.com/*"});
    let tab;
    let created = false;

    // Filter for dashboard tabs (URL does NOT contain "/notebook/")
    const dashboardTab = tabs.find(t => !t.url.includes("/notebook/"));

    if (dashboardTab) {
      tab = dashboardTab;
      console.log("Found existing Dashboard tab:", tab.id);
    } else {
      console.log("No Dashboard tab found (only notebook pages or none). Creating new background tab...");
      // Create a new tab specifically for the dashboard
      tab = await chrome.tabs.create({url: "https://notebooklm.google.com/", active: false});
      created = true;
      
      // Wait for tab to load
      await new Promise((resolve) => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === tab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        });
      });
    }

    // 2. Wait for tab to be ready and check URL
    console.log("Waiting for tab to be ready...");
    
    // If we created it, we already waited. If we found it, it might be loading.
    // Let's double check the URL before injecting.
    
    // Re-query the tab to get the latest status/URL
    let updatedTab = await chrome.tabs.get(tab.id);
    console.log(`Target Tab ID: ${updatedTab.id}`);
    console.log(`Target Tab URL: ${updatedTab.url}`);
    console.log(`Target Tab Status: ${updatedTab.status}`);
    console.log(`Target Tab Discarded: ${updatedTab.discarded}`);

    // Handle Discarded/Unloaded Tabs (Memory Saver)
    if (updatedTab.discarded || updatedTab.status === 'unloaded') {
      console.log("Tab is unloaded. Reloading...");
      await chrome.tabs.reload(updatedTab.id);
      
      // Wait for reload to complete
      await new Promise((resolve) => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === updatedTab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        });
      });
      
      // Get the tab again after reload
      updatedTab = await chrome.tabs.get(updatedTab.id);
    }

    // Check if we are on the right domain (Dashboard)
    // We allow redirect to /notebook/ ONLY IF it's the only notebook and Google auto-redirects (rare but possible),
    // BUT usually we want the list. If we are on a specific notebook page here, scraping will fail.
    // So we should enforce NOT being on a notebook page if we expect a list.
    // However, if the user only has ONE notebook, does Google redirect? Maybe. 
    // Let's stick to the plan: We want the list.
    
    if (updatedTab.url.includes("/notebook/")) {
        console.warn("Warning: Target tab is a specific notebook page. Scraping list might fail if list is not present.");
        // If we created this tab and it redirected to a notebook, maybe we can't get the list?
        // Or maybe the list is hidden?
        // For now, let's proceed but log it.
    }

    if (!updatedTab.url.includes("notebooklm.google.com")) {
      console.error("URL Mismatch! Current URL:", updatedTab.url);
      if (updatedTab.url.includes("accounts.google.com") || updatedTab.url.includes("Sign in")) {
         throw new Error("Redirected to Login Page. Please log in to NotebookLM in a new tab first.");
      }
      throw new Error(`Cannot inject script. URL is not notebooklm.google.com (Got: ${updatedTab.url})`);
    }

    // 3. Inject script to scrape data
    console.log("Injecting scraper into tab:", tab.id);
    const results = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: scrapeNotebooksFromPage
    });

    // 3. Cleanup (if we created the tab, close it)
    if (created) {
      chrome.tabs.remove(tab.id);
    }

    if (!results || !results[0] || !results[0].result) {
      throw new Error("Failed to execute script in tab.");
    }

    const data = results[0].result;
    console.log("Scraped data:", data);

    if (data.needsLogin) {
      throw new Error("Please log in to NotebookLM first.");
    }

    return { 
      connected: true, 
      message: `Connected! Found ${data.notebooks.length} notebooks.`,
      notebooks: data.notebooks 
    };

  } catch (error) {
    console.error("Tab Fetch error:", error);
    throw error;
  }
}

// This function runs INSIDE the NotebookLM page
async function scrapeNotebooksFromPage() {
  // Helper to wait for elements
  const waitFor = async (selector, timeout = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (document.querySelector(selector)) return true;
      await new Promise(r => setTimeout(r, 500));
    }
    return false;
  };

  // Check for login screen immediately
  if (document.body.innerText.includes("Sign in") || document.title.includes("Sign in")) {
    return { needsLogin: true };
  }

  // Wait for the container or titles to appear (SPA rendering)
  // We wait up to 10 seconds for '.project-button-title'
  const found = await waitFor('.project-button-title');
  
  if (!found) {
      // Debug: Return some info about what we see
      return { 
          needsLogin: false, 
          notebooks: [], 
          title: document.title,
          debug: "Timeout waiting for .project-button-title. Body length: " + document.body.innerHTML.length
      };
  }

  const notebooks = [];
  
  // Strategy: Find all elements that look like notebook titles
  // Based on user provided HTML: <span class="project-button-title" id="project-<UUID>-title"> Title </span>
  // User specified parent: .my-projects-container
  
  const container = document.querySelector('.my-projects-container') || document;
  const titleElements = container.querySelectorAll('.project-button-title');
  
  titleElements.forEach(el => {
    const elementId = el.getAttribute('id'); // e.g. project-edd193c6-44c8-47b5-91ee-48e58b515fff-title
    const title = el.innerText.trim();
    
    if (elementId && elementId.startsWith('project-') && elementId.endsWith('-title')) {
      // Extract UUID: remove 'project-' prefix and '-title' suffix
      const id = elementId.replace('project-', '').replace('-title', '');
      
      if (id && title) {
         // Avoid duplicates
        if (!notebooks.find(n => n.id === id)) {
          notebooks.push({ id, title });
        }
      }
    }
  });
  
  return { 
    needsLogin: false, 
    notebooks: notebooks,
    title: document.title
  };
}

// Handle Save to Notebook
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "saveToNotebook") {
    saveToNotebook(request.notebookId, request.content)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({success: false, error: err.message}));
    return true;
  }
});

async function saveToNotebook(notebookId, content) {
  try {
    const targetUrl = `https://notebooklm.google.com/notebook/${notebookId}`;
    console.log(`Navigating to notebook: ${targetUrl}`);

    // 1. Open/Find the notebook tab
    let tab = await chrome.tabs.create({url: targetUrl, active: false});
    
    // Wait for load
    await new Promise((resolve) => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === tab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        });
    });
    
    // Wait a bit more for app initialization
    await new Promise(r => setTimeout(r, 3000));

    // 2. Inject Automator
    console.log("Injecting automator...");
    const results = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      files: ['automator.js']
    });

    // 3. Run Automation
    console.log("Running automation logic...");
    // We need to pass the content to the function, but executeScript 'func' args are limited.
    // Better to inject the function code directly or use 'args'.
    
    const automationResult = await chrome.scripting.executeScript({
        target: {tabId: tab.id},
        func: (content) => {
            // This calls the function defined in automator.js (which we just injected)
            // Note: executeScript isolates contexts. 
            // If we injected automator.js as a file, it ran in the isolated world.
            // If we run this func, it also runs in the isolated world.
            // So they should see each other IF they are in the same world.
            // However, 'automator.js' defined functions globally in that context.
            return window.automateSave(content); 
        },
        args: [content]
    });
    
    // Since we defined automateSave as a top-level function in automator.js, 
    // we need to make sure it's attached to window or accessible.
    // Let's modify automator.js to attach to window to be safe, 
    // OR just include the code in the injection.
    
    // Actually, 'files' injection executes the code. 
    // Let's ensure automator.js attaches to window.
    
    if (automationResult && automationResult[0] && automationResult[0].result) {
        return automationResult[0].result;
    } else {
        throw new Error("Automation script returned no result.");
    }

  } catch (error) {
    console.error("Save error:", error);
    throw error;
  }
}
