// Global variable to track our "Session Tab"
let activeSessionTabId = null;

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
    chrome.scripting.executeScript({
      target: {tabId: tab.id},
      files: ['lib/Readability.js', 'content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        console.error("Script injection failed: " + chrome.runtime.lastError.message);
        return;
      }
      chrome.tabs.sendMessage(tab.id, {action: "parse"}, (response) => {
        if (response && response.success) {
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
      .then(result => sendResponse(result))
      .catch(err => sendResponse({success: false, error: err.message}));
    return true; // Async response
  }
  if (request.action === "saveToNotebook") {
    saveToNotebook(request.notebookId, request.content)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({success: false, error: err.message}));
    return true;
  }
});

// --- Session Management Helpers ---

async function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
        if (tab.status === 'complete') {
            resolve();
        } else {
            chrome.tabs.onUpdated.addListener(function listener(tid, info) {
                if (tid === tabId && info.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(listener);
                    resolve();
                }
            });
        }
    });
  });
}

async function waitForUrl(tabId, urlPart, timeout = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        try {
            const tab = await chrome.tabs.get(tabId);
            if (tab.url.includes(urlPart)) return true;
        } catch(e) { return false; }
        await new Promise(r => setTimeout(r, 500));
    }
    return false;
}

async function ensureDashboardTab() {
  // 1. Check if existing session is valid
  if (activeSessionTabId) {
    try {
      const tab = await chrome.tabs.get(activeSessionTabId);
      if (tab.url.includes("notebooklm.google.com")) {
        if (tab.discarded || tab.status === 'unloaded') {
            console.log("Session tab unloaded, reloading...");
            await chrome.tabs.reload(activeSessionTabId);
            await waitForTabLoad(activeSessionTabId);
        }
        return activeSessionTabId;
      }
    } catch (e) {
      console.log("Session tab lost, finding new one...");
      activeSessionTabId = null;
    }
  }

  // 2. Find existing Dashboard tab (Strict Matching)
  let tabs = await chrome.tabs.query({url: "https://notebooklm.google.com/*"});
  const dashboardTab = tabs.find(t => !t.url.includes("/notebook/"));

  if (dashboardTab) {
    activeSessionTabId = dashboardTab.id;
    console.log("Found existing Dashboard tab:", activeSessionTabId);
  } else {
    // 3. Create new tab
    console.log("Creating new background tab...");
    const tab = await chrome.tabs.create({url: "https://notebooklm.google.com/", active: false});
    activeSessionTabId = tab.id;
    await waitForTabLoad(activeSessionTabId);
  }
  
  return activeSessionTabId;
}

// --- Main Functions ---

async function fetchNotebooks() {
  try {
    console.log("Starting Session-Based Fetch...");
    const tabId = await ensureDashboardTab();
    
    // Ensure we are on the dashboard
    const tab = await chrome.tabs.get(tabId);
    if (tab.url.includes("/notebook/")) {
        console.log("Tab is in a notebook, navigating back to dashboard...");
        await chrome.tabs.update(tabId, {url: "https://notebooklm.google.com/"});
        await waitForTabLoad(tabId);
    }

    // Inject scraper
    console.log("Injecting scraper...");
    const results = await chrome.scripting.executeScript({
      target: {tabId: tabId},
      func: scrapeNotebooksFromPage
    });

    if (!results || !results[0] || !results[0].result) {
      throw new Error("Script injection failed or returned no data");
    }

    const data = results[0].result;
    console.log("Scraper Result:", data);
    if (data.debug) console.log("Scraper Debug Log:\n", data.debug);
    
    // NOTE: We DO NOT close the tab anymore. We keep it for the session.
    
    if (data.needsLogin) {
       throw new Error("Please log in to NotebookLM in the opened tab.");
    }

    return { success: true, data: data };

  } catch (error) {
    console.error("Fetch error:", error);
    return { success: false, error: error.message };
  }
}

async function saveToNotebook(notebookId, content) {
  try {
    console.log(`Starting Save to ${notebookId} using Session Tab...`);
    const tabId = await ensureDashboardTab();
    
    // 1. Check if we are already in the target notebook
    let tab = await chrome.tabs.get(tabId);
    
    // We want to be in .../notebook/notebookId
    if (!tab.url.includes(notebookId)) {
        console.log("Not in target notebook. Navigating...");
        
        // If we are not on dashboard, go there first
        if (tab.url.includes("/notebook/") && !tab.url.includes(notebookId)) {
             await chrome.tabs.update(tabId, {url: "https://notebooklm.google.com/"});
             await waitForTabLoad(tabId);
        }
        
        // Now we should be on dashboard. Find and click the notebook.
        // Inject navigation script
        await chrome.scripting.executeScript({
            target: {tabId: tabId},
            func: (id) => {
                const titleId = `project-${id}-title`;
                const titleEl = document.getElementById(titleId);
                if (!titleEl) throw new Error(`Notebook ${id} not found on dashboard`);
                
                // Find the clickable card/button
                // Structure: <project-button> <mat-card> <button class="primary-action-button">
                const card = titleEl.closest('mat-card');
                if (!card) throw new Error("Could not find card for notebook");
                
                const btn = card.querySelector('.primary-action-button');
                if (!btn) throw new Error("Could not find click target for notebook");
                
                btn.click();
            },
            args: [notebookId]
        });
        
        // Wait for navigation to complete
        console.log("Waiting for navigation to notebook...");
        const arrived = await waitForUrl(tabId, notebookId);
        if (!arrived) throw new Error("Navigation timeout: Did not arrive at notebook URL");
        
        // Wait a bit for the notebook app to initialize
        await new Promise(r => setTimeout(r, 3000));
    } else {
        console.log("Already in target notebook.");
    }

    // 2. Inject Automation Script
    await chrome.scripting.executeScript({
      target: {tabId: tabId},
      files: ['automator.js']
    });

    // 3. Execute Automation
    console.log("Executing automation...");
    const automationResult = await chrome.scripting.executeScript({
      target: {tabId: tabId},
      func: (text) => window.automateSave(text),
      args: [content]
    });

    if (automationResult && automationResult[0] && automationResult[0].result) {
       return automationResult[0].result;
    } else {
       throw new Error("Automation script returned no result");
    }

  } catch (error) {
    console.error("Save error:", error);
    throw error;
  }
}

// This function runs INSIDE the NotebookLM page
async function scrapeNotebooksFromPage() {
  const logs = [];
  const log = (msg) => logs.push(`[Scraper] ${msg}`);

  // Helper to wait for elements
  const waitFor = async (selector, timeout = 10000) => {
    log(`Waiting for ${selector}...`);
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (document.querySelector(selector)) {
          log(`Found ${selector}!`);
          return true;
      }
      await new Promise(r => setTimeout(r, 500));
    }
    log(`Timeout waiting for ${selector}`);
    return false;
  };

  // Helper to simulate a full click sequence
  const simulateClick = (element) => {
      const opts = { bubbles: true, cancelable: true, view: window };
      element.dispatchEvent(new MouseEvent('mousedown', opts));
      element.dispatchEvent(new MouseEvent('mouseup', opts));
      element.dispatchEvent(new MouseEvent('click', opts));
  };

  try {
      // 1. Initial Wait
      log("Starting... waiting 2s for hydration");
      await new Promise(r => setTimeout(r, 2000));

      // Check for login
      if (document.body.innerText.includes("Sign in") || document.title.includes("Sign in")) {
        log("Login screen detected");
        return { needsLogin: true, logs };
      }

      // Switch to "My Notebooks" tab
      const toggleGroup = document.querySelector('mat-button-toggle-group[name="projectSection"]');
      log(`Toggle group found: ${!!toggleGroup}`);
      
      if (toggleGroup) {
          const toggles = toggleGroup.querySelectorAll('mat-button-toggle button');
          log(`Found ${toggles.length} toggle buttons`);
          
          if (toggles.length >= 2) {
              const myNotebooksBtn = toggles[1];
              const isChecked = myNotebooksBtn.getAttribute('aria-checked') === 'true';
              log(`'My Notebooks' checked status: ${isChecked}`);
              
              if (!isChecked) {
                  log("Clicking 'My Notebooks'...");
                  simulateClick(myNotebooksBtn);
                  await new Promise(r => setTimeout(r, 2000)); 
              }
          }
      }

      // Wait for titles
      const found = await waitFor('.project-button-title');
      
      if (!found) {
          const bodyText = document.body.innerText.substring(0, 500);
          const htmlLen = document.body.innerHTML.length;
          log(`Failed to find titles. HTML Len: ${htmlLen}, Preview: ${bodyText}`);
          return { 
              needsLogin: false, 
              notebooks: [], 
              title: document.title,
              debug: logs.join('\n')
          };
      }

      const notebooks = [];
      const titleElements = document.querySelectorAll('.project-button-title');
      log(`Found ${titleElements.length} title elements`);
      
      titleElements.forEach(titleEl => {
          const elementId = titleEl.getAttribute('id');
          const title = titleEl.innerText.trim();
          log(`Checking element: id=${elementId}, title=${title}`);
          
          if (elementId && elementId.startsWith('project-') && elementId.endsWith('-title')) {
              const id = elementId.replace('project-', '').replace('-title', '');
              if (id && title) {
                  if (!notebooks.find(n => n.id === id)) {
                      notebooks.push({ id, title });
                  }
              }
          }
      });
      
      log(`Extracted ${notebooks.length} unique notebooks`);
      
      return { 
        needsLogin: false, 
        notebooks: notebooks,
        title: document.title,
        debug: logs.join('\n')
      };

  } catch (e) {
      log(`Error: ${e.message}`);
      return { notebooks: [], debug: logs.join('\n'), error: e.message };
  }
}
