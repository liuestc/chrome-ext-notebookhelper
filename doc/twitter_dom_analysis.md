# Twitter (X.com) DOM Analysis

Since the automated tool was redirected to the login page, we are basing this analysis on the standard React structure used by X.com. We need to verify these selectors on a live, logged-in session.

## Core Selectors (Confirmed)

We have successfully verified the main container selector on a live profile page (2025-01-05).

### 1. Tweet Container
- **Selector:** `article[data-testid="tweet"]`
- **Status:** ✅ **CONFIRMED**
- **Description:** The main container for a single tweet.

### 2. Action Bar (Injection Point)
- **Selector:** `div[role="group"]`
- **Status:** ✅ **CONFIRMED** (Visible in DOM structure)
- **Description:** The row of icons at the bottom.

### 3. Content Extraction (High Confidence)

Based on the confirmed presence of `data-testid` attributes, the following are highly likely to be correct:

| Data Point | Selector | Status |
| :--- | :--- | :--- |
| **Author Name** | `div[data-testid="User-Name"]` | High Confidence |
| **Tweet Text** | `div[data-testid="tweetText"]` | High Confidence |
| **Images** | `div[data-testid="tweetPhoto"] img` | High Confidence |
| **Video** | `div[data-testid="videoPlayer"]` | High Confidence |
| **Timestamp** | `time` | High Confidence |

### Raw DOM Snippet (Captured)
```html
<article ... data-testid="tweet">
  <div class="css-175oi2r ...">
    ...
    <div data-testid="socialContext">...</div>
    ...
  </div>
</article>
```

## Verification Steps (For User)

1.  Open [x.com](https://x.com) and log in.
2.  Right-click on any tweet and select **Inspect**.
3.  Press `Cmd+F` (Mac) or `Ctrl+F` (Windows) in the Elements panel.
4.  Search for `data-testid="tweet"`. Does it highlight the whole tweet?
5.  Search for `data-testid="like"`. Does it highlight the heart button?
6.  Search for `data-testid="tweetText"`. Does it highlight the text?

## Proposed Implementation Strategy

1.  **Observer:** Use a `MutationObserver` to watch for new `article[data-testid="tweet"]` elements appearing in the DOM (infinite scroll).
2.  **Injection:** For each new tweet found:
    - Check if we already injected a button (to avoid duplicates).
    - Find the Action Bar (`div[role="group"]`).
    - Create a `div` (mimicking the style of existing buttons) with an SVG icon.
    - Append it to the Action Bar.
3.  **Click Handler:**
    - On click, traverse up to find the parent `article`.
    - Run `parseTweet(article)` to extract data.
    - Send message to background script to save.
