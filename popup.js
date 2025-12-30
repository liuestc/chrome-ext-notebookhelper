document.addEventListener('DOMContentLoaded', () => {
  const notebookSelect = document.getElementById('notebook-select');
  const btnAdd = document.getElementById('btn-add');
  const btnCreate = document.getElementById('btn-create');
  const statusDiv = document.getElementById('status');

  let currentNotebooks = [];

  function showStatus(msg, type = 'info') {
    statusDiv.textContent = msg;
    statusDiv.className = 'status ' + type;
    statusDiv.style.display = 'block';
  }

  // 1. Auto-fetch notebooks on load
  chrome.runtime.sendMessage({action: "fetchNotebooks"}, (response) => {
    if (chrome.runtime.lastError) {
      notebookSelect.innerHTML = '<option disabled>连接失败</option>';
      showStatus('Error: ' + chrome.runtime.lastError.message, 'error');
      return;
    }

    if (response && response.success) {
      if (response.data.notebooks && response.data.notebooks.length > 0) {
        currentNotebooks = response.data.notebooks;
        notebookSelect.innerHTML = ''; // Clear loading message
        
        response.data.notebooks.forEach(nb => {
          const option = document.createElement('option');
          option.value = nb.id;
          option.textContent = nb.title;
          notebookSelect.appendChild(option);
        });
        
        // Enable button
        btnAdd.disabled = false;
        showStatus(`已连接，找到 ${response.data.notebooks.length} 个笔记本`, 'success');
        setTimeout(() => statusDiv.style.display = 'none', 2000); // Hide success msg
      } else {
        notebookSelect.innerHTML = '<option disabled>未找到笔记本</option>';
        showStatus('未找到笔记本，请先创建', 'info');
      }
    } else {
      notebookSelect.innerHTML = '<option disabled>加载失败</option>';
      showStatus(response.error || '加载失败，请检查登录状态', 'error');
    }
  });

  // 2. Handle "Add to Notebook"
  btnAdd.addEventListener('click', () => {
    const notebookId = notebookSelect.value;
    const notebookTitle = notebookSelect.options[notebookSelect.selectedIndex].text;
    
    if (!notebookId) return;

    btnAdd.disabled = true;
    btnAdd.textContent = "正在处理...";
    showStatus(`正在保存到 "${notebookTitle}"...`, 'info');

    executeExtraction((article) => {
      // Basic Markdown Format
      const markdown = `# ${article.title}\n\n` +
             `**Source:** ${article.url}\n\n` +
             `---\n\n` +
             `${article.textContent}\n`;

      chrome.runtime.sendMessage({
        action: "saveToNotebook",
        notebookId: notebookId,
        content: markdown
      }, (saveResponse) => {
        btnAdd.disabled = false;
        btnAdd.textContent = "添加到笔记本";

        if (chrome.runtime.lastError) {
          showStatus('Error: ' + chrome.runtime.lastError.message, 'error');
        } else if (saveResponse && saveResponse.success) {
          showStatus('保存成功！', 'success');
          setTimeout(() => window.close(), 1500);
        } else {
          showStatus('保存失败: ' + (saveResponse ? saveResponse.error : 'Unknown'), 'error');
        }
      });
    });
  });

  // 3. Handle "Create New Notebook"
  btnCreate.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
  });

  // --- Helper Functions (Same as before) ---

  function executeExtraction(callback) {
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
      if (!tabs[0]) {
        showStatus('No active tab found.', 'error');
        btnAdd.disabled = false;
        btnAdd.textContent = "添加到笔记本";
        return;
      }

      // Inject script if needed (idempotent)
      chrome.scripting.executeScript({
        target: {tabId: tabs[0].id},
        files: ['lib/Readability.js', 'content.js']
      }, () => {
        if (chrome.runtime.lastError) {
          // Script might already be there or cannot access (e.g. chrome://)
          // Try sending message anyway
        }

        chrome.tabs.sendMessage(tabs[0].id, {action: "parse"}, (response) => {
          if (chrome.runtime.lastError) {
             // If message fails, maybe script wasn't injected properly or page is restricted
             showStatus('无法读取页面内容 (可能受权限限制)', 'error');
             btnAdd.disabled = false;
             btnAdd.textContent = "添加到笔记本";
             return;
          }

          if (response && response.success) {
            // Add URL to article object for formatting
            response.data.url = tabs[0].url;
            callback(response.data);
          } else {
            showStatus('解析失败: ' + (response ? response.error : 'Unknown'), 'error');
            btnAdd.disabled = false;
            btnAdd.textContent = "添加到笔记本";
          }
        });
      });
    });
  }
});
