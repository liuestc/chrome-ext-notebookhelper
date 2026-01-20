// Import the NotebookLM RPC Client
importScripts('notebooklm_client.js');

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
      files: ['lib/Readability.js', 'lib/turndown.js', 'content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        console.error("Script injection failed: " + chrome.runtime.lastError.message);
        return;
      }
      chrome.tabs.sendMessage(tab.id, {action: "parse"}, (response) => {
        if (response && response.success) {
          // For now, just copy to clipboard as a fallback or user feedback
          // Ideally, this would open the popup or save to the last used notebook
          // But without UI interaction to pick a notebook, we can't "Save to Notebook" directly from context menu easily
          // unless we store a "default notebook".
          // For this refactor, we keep the original behavior (copy to clipboard) or we could enhance it later.
          // The original code copied to clipboard, so we keep that.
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
         `${article.markdown || article.textContent}\n`;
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
  if (request.action === "createNotebook") {
    createNotebook(request.title)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({success: false, error: err.message}));
    return true;
  }
});

// --- Main Functions (RPC Based) ---

async function fetchNotebooks() {
  try {
    console.log("Initializing NotebookLM Client...");
    // 1. Initialize Client (fetches tokens)
    const client = await NotebookLMClient.create();
    
    // 2. Fetch Notebooks via RPC
    console.log("Fetching notebooks via RPC...");
    const notebooks = await client.listNotebooks();
    
    console.log(`Successfully fetched ${notebooks.length} notebooks.`);
    return { success: true, data: { notebooks } };

  } catch (error) {
    console.error("Fetch error:", error);
    return { success: false, error: error.message };
  }
}

async function saveToNotebook(notebookId, content) {
  try {
    console.log(`Saving to notebook ${notebookId}...`);
    // 1. Initialize Client
    const client = await NotebookLMClient.create();
    
    // 2. Add Source via RPC
    // We treat the content as a "pasted text" source
    console.log("Sending RPC request...");
    await client.addTextSource(notebookId, content);
    
    console.log("Save successful.");
    return { success: true };

  } catch (error) {
    console.error("Save error:", error);
    return { success: false, error: error.message };
  }
}

async function createNotebook(title) {
  try {
    console.log(`Creating notebook "${title}"...`);
    const client = await NotebookLMClient.create();
    const notebook = await client.createNotebook(title);
    return { success: true, data: notebook };
  } catch (error) {
    console.error("Create error:", error);
    return { success: false, error: error.message };
  }
}
