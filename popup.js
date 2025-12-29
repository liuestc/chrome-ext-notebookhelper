document.addEventListener('DOMContentLoaded', () => {
  const btnCopy = document.getElementById('btn-copy');
  const btnDownload = document.getElementById('btn-download');
  const statusDiv = document.getElementById('status');

  function showStatus(msg, type = 'info') {
    statusDiv.textContent = msg;
    statusDiv.className = 'status ' + type;
    statusDiv.style.display = 'block';
  }

  function executeExtraction(callback) {
    showStatus('Injecting script...', 'info');
    
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
      if (!tabs[0]) {
        showStatus('No active tab found.', 'error');
        return;
      }

      chrome.scripting.executeScript({
        target: {tabId: tabs[0].id},
        files: ['lib/Readability.js', 'content.js']
      }, () => {
        if (chrome.runtime.lastError) {
          showStatus('Error injecting script: ' + chrome.runtime.lastError.message, 'error');
          return;
        }

        showStatus('Parsing content...', 'info');
        chrome.tabs.sendMessage(tabs[0].id, {action: "parse"}, (response) => {
          if (chrome.runtime.lastError) {
            showStatus('Error communicating: ' + chrome.runtime.lastError.message, 'error');
            return;
          }

          if (response && response.success) {
            callback(response.data);
          } else {
            showStatus('Extraction failed: ' + (response ? response.error : 'Unknown error'), 'error');
          }
        });
      });
    });
  }

  function formatMarkdown(article, url) {
    return `# ${article.title}\n\n` +
           `**By:** ${article.byline || 'Unknown'}\n` +
           `**Source:** ${url}\n\n` +
           `---\n\n` +
           `${article.textContent}\n`; // Readability returns textContent, but we might want to convert HTML to MD properly later. For now textContent is safer for simple copy.
           // Actually, Readability returns 'content' (HTML) and 'textContent' (raw text).
           // For NotebookLM, pasting raw text is fine, but Markdown is better.
           // Since we don't have a Turndown library yet, let's use textContent for now or simple HTML cleaning if needed.
           // Let's stick to textContent for the MVP to ensure it works, or maybe just the raw HTML if NotebookLM accepts it?
           // NotebookLM handles pasted text well.
  }
  
  // Improved Markdown formatting using a simple HTML-to-Markdown approach (or just text for now)
  // We'll use the textContent from Readability which is usually clean.
  // But we can also try to use the HTML content if we want to preserve some structure.
  // For this MVP, let's use the textContent but formatted nicely.

  btnCopy.addEventListener('click', () => {
    executeExtraction((article) => {
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        const markdown = formatMarkdown(article, tabs[0].url);
        navigator.clipboard.writeText(markdown).then(() => {
          showStatus('Copied to clipboard!', 'success');
          setTimeout(() => window.close(), 1500);
        }).catch(err => {
          showStatus('Clipboard error: ' + err, 'error');
        });
      });
    });
  });

  btnDownload.addEventListener('click', () => {
    executeExtraction((article) => {
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        const markdown = formatMarkdown(article, tabs[0].url);
        const blob = new Blob([markdown], {type: 'text/markdown'});
        const url = URL.createObjectURL(blob);
        const filename = (article.title || 'notebooklm-export').replace(/[^a-z0-9]/gi, '_').toLowerCase() + '.md';
        
        chrome.downloads.download({
          url: url,
          filename: filename,
          saveAs: true
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                showStatus('Download failed: ' + chrome.runtime.lastError.message, 'error');
            } else {
                showStatus('Download started!', 'success');
            }
        });
      });
    });
  });

  const btnNotebooks = document.getElementById('btn-notebooks');
  const notebookList = document.getElementById('notebook-list');

  btnNotebooks.addEventListener('click', () => {
    showStatus('Connecting to NotebookLM...', 'info');
    chrome.runtime.sendMessage({action: "fetchNotebooks"}, (response) => {
      if (chrome.runtime.lastError) {
        showStatus('Error: ' + chrome.runtime.lastError.message, 'error');
        return;
      }
      
      if (response && response.success) {
        showStatus('Connected!', 'success');
        notebookList.style.display = 'block';
        
        if (response.data.notebooks && response.data.notebooks.length > 0) {
            notebookList.innerHTML = '<strong>Select a Notebook:</strong><br>';
            const list = document.createElement('div');
            list.style.cssText = "max-height: 150px; overflow-y: auto; margin-top: 5px; border: 1px solid #eee; border-radius: 4px;";
            
            response.data.notebooks.forEach(nb => {
                const item = document.createElement('div');
                item.textContent = nb.title;
                item.style.cssText = "padding: 6px; cursor: pointer; border-bottom: 1px solid #f0f0f0; font-size: 12px;";
                item.onmouseover = () => item.style.backgroundColor = "#f1f3f4";
                item.onmouseout = () => item.style.backgroundColor = "transparent";
                
                item.onclick = () => {
                    showStatus(`Saving to ${nb.title}...`, 'info');
                    
                    // 1. Get content first
                    executeExtraction((article) => {
                        const markdown = formatMarkdown(article, tabs[0].url);
                        
                        // 2. Send to background
                        chrome.runtime.sendMessage({
                            action: "saveToNotebook",
                            notebookId: nb.id,
                            content: markdown
                        }, (saveResponse) => {
                            if (chrome.runtime.lastError) {
                                showStatus('Error: ' + chrome.runtime.lastError.message, 'error');
                            } else if (saveResponse && saveResponse.success) {
                                showStatus('Saved successfully!', 'success');
                            } else {
                                showStatus('Save failed: ' + (saveResponse ? saveResponse.error : 'Unknown'), 'error');
                            }
                        });
                    });
                };
                list.appendChild(item);
            });
            notebookList.appendChild(list);
        } else {
            notebookList.textContent = "Connected, but no notebooks found. (Check DOM parser)";
        }
        
      } else {
        showStatus('Failed: ' + (response ? response.error : 'Unknown'), 'error');
        if (response && response.error && response.error.includes('log in')) {
             notebookList.style.display = 'block';
             notebookList.innerHTML = '<a href="https://notebooklm.google.com/" target="_blank">Click here to log in</a>';
        }
      }
    });
  });
});
