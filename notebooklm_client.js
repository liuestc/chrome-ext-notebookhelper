/**
 * NotebookLM RPC Client
 * Reverse engineered from the official NotebookLM web application and extension.
 */
class NotebookLMClient {
  constructor(authParams) {
    this.authParams = authParams; // { authuser, at, bl }
  }

  /**
   * Factory method to create an authenticated client.
   * Fetches the NotebookLM homepage to extract the necessary tokens.
   * @param {number} authuser - The Google account index (default 0).
   * @returns {Promise<NotebookLMClient>}
   */
  static async create(authuser = 0) {
    try {
      const url = `https://notebooklm.google.com/${authuser ? `?authuser=${authuser}` : ''}`;
      const response = await fetch(url, { credentials: 'include' });
      const html = await response.text();

      // Extract tokens using regex
      const at = html.match(/"SNlM0e":"([^"]+)"/)?.[1];
      const bl = html.match(/"cfb2h":"([^"]+)"/)?.[1];

      if (!at || !bl) {
        throw new Error('Please log in to NotebookLM (https://notebooklm.google.com/) first.');
      }

      return new NotebookLMClient({ authuser, at, bl });
    } catch (error) {
      console.error("Failed to initialize NotebookLM client:", error);
      throw new Error("Failed to connect to NotebookLM. Please check your network and login status.");
    }
  }

  /**
   * Executes a batch RPC request.
   * @param {string} rpcId - The RPC method ID (e.g., 'wXbhsf').
   * @param {Array} args - The arguments for the RPC method.
   * @returns {Promise<any>} - The result data from the RPC response.
   */
  async execute(rpcId, args) {
    const url = new URL('https://notebooklm.google.com/_/LabsTailwindUi/data/batchexecute');
    
    // Query parameters
    url.searchParams.set('rpcids', rpcId);
    url.searchParams.set('source-path', '/');
    url.searchParams.set('bl', this.authParams.bl);
    if (this.authParams.authuser) {
      url.searchParams.set('authuser', this.authParams.authuser);
    }
    url.searchParams.set('hl', 'en'); 
    url.searchParams.set('_reqid', (Math.floor(Math.random() * 900000) + 100000).toString()); // Match jA() logic

    // Body parameters
    const body = new URLSearchParams();
    body.append('at', this.authParams.at);
    
    // The f.req format is a nested JSON array: [[[rpcId, argsJson, null, "generic"]]]
    const reqPayload = JSON.stringify([[
      [rpcId, JSON.stringify(args), null, "generic"]
    ]]);
    body.append('f.req', reqPayload);

    const response = await fetch(url.toString(), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: body.toString()
    });

    if (!response.ok) {
      throw new Error(`RPC request failed with status ${response.status}`);
    }

    const text = await response.text();
    return this.parseResponse(text, rpcId);
  }

  /**
   * Parses the Google Batch RPC response format.
   * Format: )]}'\n<JSON_ARRAY>
   */
  /**
   * Parses the Google Batch RPC response format.
   * Format: )]}'\n<length>\n<JSON_ARRAY>\n<length>\n<JSON_ARRAY>...
   */
  /**
   * Parses the Google Batch RPC response format.
   * Matches IA function from 3.21.0_0: splits by newline, skips first 2 lines.
   */
  parseResponse(rawText, rpcId) {
    try {
      // IA implementation: n.split('\n').slice(2).join("")
      const lines = rawText.split('\n');
      if (lines.length < 3) {
         // Fallback if response is shorter than expected (e.g. just )]}' and JSON)
         // Some responses might not have the empty line.
         const cleanText = rawText.replace(/^\)]}'\n/, '');
         try {
            const data = JSON.parse(cleanText);
            return this.extractData(data, rpcId);
         } catch (e) {
             // Continue to try the slice(2) method
         }
      }

      const jsonStr = lines.slice(2).join("");
      if (!jsonStr) {
        throw new Error("Empty JSON string after slicing");
      }

      const data = JSON.parse(jsonStr);
      return this.extractData(data, rpcId);
    } catch (e) {
      console.error("Failed to parse RPC JSON:", e);
      console.debug("Raw response:", rawText);
      throw new Error("Failed to parse NotebookLM response.");
    }
  }

  extractData(data, rpcId) {
      // Structure: [["wrb.fr", rpcId, jsonResult, ...], ...]
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item[0] === "wrb.fr" && item[1] === rpcId) {
            return JSON.parse(item[2]);
          }
        }
      }
      console.warn("RPC response parsed but no matching data found for ID:", rpcId, data);
      return null;
  }

  /**
   * Fetches the list of notebooks.
   * RPC ID: wXbhsf
   */
  async listNotebooks() {
    // Args: [null, 1] seems to be the standard request for listing
    const data = await this.execute("wXbhsf", [null, 1]);
    
    // data[0] contains the list of notebooks
    const notebooksRaw = data?.[0] || [];
    
    return notebooksRaw.map(nb => ({
      id: nb[2],
      title: nb[0] || "Untitled",
      emoji: nb[3],
      // nb[5][1] appears to be a timestamp (microseconds), useful for sorting
      updatedAt: nb[5]?.[1]
    })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); // Sort by recent
  }

  /**
   * Creates a new notebook.
   * RPC ID: CCqFvf
   */
  async createNotebook(title, emoji = "📔") {
    // Args: [title, emoji]
    const data = await this.execute("CCqFvf", [title, emoji]);
    // data[2] is the new notebook ID
    if (data && data[2]) {
      return { id: data[2], title, emoji };
    }
    throw new Error("Failed to create notebook");
  }

  /**
   * Adds a source (URL) to a notebook.
   * RPC ID: izAoDd
   */
  async addSource(notebookId, url) {
    // Determine source structure based on URL type (e.g., YouTube vs generic)
    let sourceData;
    if (url.includes("youtube.com") || url.includes("youtu.be")) {
      // YouTube format: [null, null, null, null, null, null, null, [url]]
      sourceData = [null, null, null, null, null, null, null, [url]];
    } else {
      // Generic URL format: [null, null, [url]]
      sourceData = [null, null, [url]];
    }

    // Args: [[sourceData], notebookId, [2]]
    // Note: The first arg is an array of sources
    return await this.execute("izAoDd", [[sourceData], notebookId, [2]]);
  }

  /**
   * Adds text content as a source to a notebook.
   * RPC ID: izAoDd
   */
  async addTextSource(notebookId, content, title = "Pasted Text") {
    // Text source format:
    // [null, ["pasted text", content], null, 2, null, null, null, null, null, null, 1]
    // The "1" at the end might indicate it's a pasted text type.
    const sourceData = [null, ["pasted text", content], null, 2, null, null, null, null, null, null, 1];

    // Args: [[sourceData], notebookId, [2]]
    return await this.execute("izAoDd", [[sourceData], notebookId, [2]]);
  }
}

// Export for use in background.js (via importScripts or ES modules)
// Since we use importScripts, we can just attach it to global or let it be defined.
self.NotebookLMClient = NotebookLMClient;
