// Keep editorial labels outside the WhatsApp bubble and its original text.
export function circleMessage(bubble, parts) {
  if (!parts.length) return bubble;
  const frame = document.createElement("div");
  frame.className = "chat-annotation";
  frame.classList.toggle("sent-annotation", bubble.classList.contains("from-shop"));
  const labels = document.createElement("div");
  labels.className = "chat-annotation-labels";
  for (const label of new Set(parts.flatMap(part => part.labels))) {
    const tag = document.createElement("span");
    tag.textContent = label;
    labels.append(tag);
  }
  frame.append(labels,bubble);
  return frame;
}

function appendKeyPassage(parent,part) {
  let end = 0;
  for (const {start,length,label} of part.spans) {
    const from = Math.max(start,end);
    if (from >= start + length) continue;
    const mark = document.createElement("span");
    mark.className = "key-passage";
    mark.title = label;
    mark.textContent = part.text.slice(from,start + length);
    parent.append(part.text.slice(end,from),mark);
    end = start + length;
  }
  parent.append(part.text.slice(end));
}

export function appendChatText(parent,text,parts) {
  let end = 0;
  for (const part of parts) {
    const start = text.indexOf(part.text,end);
    if (start < 0) continue;
    parent.append(text.slice(end,start));
    appendKeyPassage(parent,part);
    end = start + part.text.length;
  }
  parent.append(text.slice(end));
}
