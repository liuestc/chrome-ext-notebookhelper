chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "parse") {
    try {
      // Check if Readability is loaded
      if (typeof Readability === 'undefined') {
        throw new Error("Readability library not loaded");
      }

      // Clone the document to avoid modifying the live page
      const documentClone = document.cloneNode(true);
      
      // Use Readability to parse
      const reader = new Readability(documentClone);
      const article = reader.parse();

      if (!article) {
        throw new Error("Readability failed to parse article");
      }

      // Convert HTML content to Markdown using Turndown
      // We check if TurndownService is available (injected via background.js)
      if (typeof TurndownService === 'undefined') {
          throw new Error("Turndown library not loaded");
      }

      const turndownService = new TurndownService({
          headingStyle: 'atx',
          codeBlockStyle: 'fenced'
      });
      
      // Configure Turndown to keep images
      turndownService.addRule('images', {
          filter: 'img',
          replacement: function (content, node) {
              const alt = node.alt || '';
              const src = node.getAttribute('src') || '';
              return src ? `![${alt}](${src})` : '';
          }
      });

      // Convert the full HTML content, not just textContent
      const markdownContent = turndownService.turndown(article.content);

      // We attach the markdown to the article object
      article.markdown = markdownContent;

      sendResponse({success: true, data: article});
    } catch (e) {
      console.error("NotebookLM Saver Error:", e);
      sendResponse({success: false, error: e.toString()});
    }
  } else if (request.action === "copyToClipboard") {
    // Handle copy request from background script
    navigator.clipboard.writeText(request.data).then(() => {
      // Optional: Show a small toast/alert in the page to confirm
      const toast = document.createElement('div');
      toast.textContent = "Saved to NotebookLM Clipboard!";
      toast.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: #1a73e8;
        color: white;
        padding: 10px 20px;
        border-radius: 4px;
        z-index: 999999;
        font-family: sans-serif;
        box-shadow: 0 2px 5px rgba(0,0,0,0.2);
      `;
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3000);
      sendResponse({success: true});
    }).catch(err => {
      console.error("Clipboard write failed", err);
      sendResponse({success: false, error: err.toString()});
    });
    return true; // Keep channel open for async response
  }
});
