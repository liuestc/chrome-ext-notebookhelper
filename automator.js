// This script runs inside the NotebookLM page to automate the "Add Source" flow

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForElement(selector, timeout = 5000) {
  const startTime = Date.now();
  while (Date.now() - startTime < timeout) {
    const el = document.querySelector(selector);
    if (el) return el;
    await sleep(500);
  }
  return null;
}

async function waitForText(text, timeout = 5000) {
  const startTime = Date.now();
  while (Date.now() - startTime < timeout) {
    // XPath to find element by text
    const xpath = `//*[contains(text(), '${text}')]`;
    const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
    if (result.singleNodeValue) return result.singleNodeValue;
    await sleep(500);
  }
  return null;
}

async function automateSave(content) {
  try {
    console.log("Starting automation (Robust Mode)...");
    
    // Helper to find element by Material Icon name
    const findByIcon = (iconName) => {
      const icons = Array.from(document.querySelectorAll('mat-icon'));
      const targetIcon = icons.find(i => i.textContent.trim() === iconName);
      return targetIcon ? targetIcon.closest('button, mat-chip') : null;
    };

    // 1. Trigger "Add Source" flow
    // Scenario A: Non-empty notebook -> Click "Add Source" button (Icon: 'add')
    // Scenario B: Empty notebook -> "Copied text" chip might be directly visible OR we need to find a way to trigger it.
    // User says: If empty, there is a [Copied text] button (chip).
    
    let addSourceBtn = document.querySelector('.add-source-button');
    
    if (addSourceBtn) {
        console.log("Found .add-source-button (Non-empty state)");
        addSourceBtn.click();
        await sleep(1000);
    } else {
        console.log("No .add-source-button found. Checking for 'add' icon...");
        const addIconBtn = findByIcon('add');
        if (addIconBtn) {
             console.log("Found 'add' icon button");
             addIconBtn.click();
             await sleep(1000);
        } else {
            console.log("Assuming Empty State or 'Copied text' is already visible");
        }
    }

    // 2. Click "Copied text" (Icon: 'article')
    // In both scenarios (after clicking Add Source, or directly in empty state), we look for the 'article' icon.
    const copiedTextBtn = findByIcon('article');
    if (!copiedTextBtn) {
        // Debug: print all icons found
        const allIcons = Array.from(document.querySelectorAll('mat-icon')).map(i => i.textContent.trim());
        throw new Error(`Could not find 'Copied text' button (Icon: article). Found icons: ${allIcons.slice(0, 10).join(', ')}...`);
    }
    
    copiedTextBtn.click();
    console.log("Clicked 'Copied text' button");
    await sleep(1000);

    // 3. Find Textarea
    // User provided: textarea[formcontrolname="text"]
    const textarea = await waitForElement('textarea[formcontrolname="text"]');
    if (!textarea) throw new Error("Could not find textarea[formcontrolname='text']");
    
    // 4. Input Content
    textarea.focus();
    textarea.value = content;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    console.log("Entered text");
    await sleep(500);

    // 5. Click Insert / Add
    // User provided: button[type="submit"]
    let insertBtn = await waitForElement('button[type="submit"]');
    
    // Sometimes the button is disabled until input is recognized
    if (insertBtn && insertBtn.disabled) {
        console.log("Button disabled, trying to trigger input again...");
        textarea.value = content + " "; // Force change
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(500);
    }
    
    if (!insertBtn) throw new Error("Could not find 'Insert' button (type='submit')");
    insertBtn.click();
    console.log("Clicked Insert");
    
    return { success: true };

  } catch (e) {
    console.error("Automation failed:", e);
    return { success: false, error: e.message };
  }
}

window.automateSave = automateSave;
