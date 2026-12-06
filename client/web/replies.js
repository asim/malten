"use strict";

function replyQuote(quote, parent, href) {
    if (!quote || (quote.expires && quote.expires <= Date.now())) return null;
    const block = document.createElement("blockquote");
    block.className = "reply-quote";
    block.dataset.parent = parent;
    if (quote.expires) block.dataset.expires = quote.expires;
    const content = document.createElement(href ? "a" : "div");
    if (href) content.href = href;
    const label = document.createElement("span");
    label.className = "reply-label";
    label.textContent = "In reply to " + (quote.author || "a reflection");
    const excerpt = document.createElement("span");
    excerpt.dir = "auto";
    const chars = Array.from(quote.text);
    excerpt.textContent = chars.length > 180 ? chars.slice(0, 179).join("") + "…" : quote.text;
    content.append(label, excerpt);
    block.append(content);
    return block;
}

function replyButton(select) {
    const button = document.createElement("button");
    button.className = "message-action";
    button.type = "button";
    button.textContent = "Reply";
    button.onclick = select;
    return button;
}

function replyComposer(panel, textarea) {
    const preview = panel.querySelector(".reply-preview");
    let parent = "";
    function clear() {
        parent = "";
        preview.replaceChildren();
        panel.hidden = true;
    }
    function unavailable() {
        preview.textContent = "Original reflection is no longer available.";
    }
    panel.querySelector("button").onclick = () => {
        clear();
        textarea.focus();
    };
    return {
        get parent() { return parent; },
        select(id, quote) {
            parent = id;
            const block = replyQuote(quote, id);
            if (block) preview.replaceChildren(block);
            else unavailable();
            panel.hidden = false;
            textarea.focus();
            panel.scrollIntoView({block: "nearest"});
        },
        unavailable,
        clear
    };
}
