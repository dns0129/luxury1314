export function createWhatsAppDock(profileImage) {
  const dock = document.createElement("nav");
  dock.className = "wa-dock";
  dock.setAttribute("aria-label", "WhatsApp 導覽");
  dock.innerHTML = `<button type="button" data-wa-view="對話" title="對話" aria-label="對話" aria-pressed="true"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8l-5 4V7a2 2 0 0 1 1-2Z"/><path d="M20.5 8.5V17a2 2 0 0 1-2 2h-1v2l-4-2h-3"/></svg></button>
              <button type="button" data-wa-view="通話" title="通話" aria-label="通話" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7.7 3.4 2.1 4a1.5 1.5 0 0 1-.3 1.8l-1.6 1.5c1.2 2.4 3.1 4.2 5.5 5.5l1.6-1.7a1.5 1.5 0 0 1 1.8-.2l3.8 2c.6.3.9 1 .7 1.6-.6 2.5-2.1 3.6-4.4 3.2C10.6 20 4 13.4 2.9 7c-.4-2.2.8-3.7 3.1-4.3.7-.1 1.4.1 1.7.7Z"/></svg></button>
              <button type="button" data-wa-view="動態" title="動態" aria-label="動態" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5.6"/><path d="M13 2.6a9.5 9.5 0 0 1 7.9 6.2m.3 5.3a9.5 9.5 0 0 1-7.7 7.2m-5.1-.6A9.5 9.5 0 0 1 3.3 16m-.7-5.2a9.5 9.5 0 0 1 6.1-7.7"/></svg></button>
              <span class="wa-divider" aria-hidden="true"></span>
              <button type="button" data-wa-view="已加星號" title="已加星號" aria-label="已加星號" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 2.7 2.8 6 6.6.9-4.8 4.7 1.2 6.6-5.8-3.2-5.8 3.2 1.1-6.6-4.8-4.7 6.7-.9Z"/></svg></button>
              <button type="button" data-wa-view="已封存" title="已封存" aria-label="已封存" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="4.5" rx="1.3"/><path d="M4.4 9v10a1 1 0 0 0 1 1h13.2a1 1 0 0 0 1-1V9M9 12h6"/></svg></button>
              <button type="button" data-wa-view="設定" title="設定" aria-label="設定" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m10 3 .5-1h3l.6 2.1 2 .9 2.1-.6 1.8 2.7-1.5 1.7.2 2.3 1.8 1.4-.9 3.1-2.3.2-1.6 1.7-.2 2.2-3.1.8-1.4-1.8-2.3-.2-1.8 1.3-2.6-1.9.7-2.1-.9-2.2-2.1-.6V10l2.2-.6.9-2.1-.6-2.2 2.7-1.7 1.8 1.4 2-.6Z"/><circle cx="11.8" cy="11.6" r="3.2"/></svg></button>
              <button type="button" class="wa-profile" data-wa-view="個人檔案" title="個人檔案" aria-label="個人檔案" aria-pressed="false"><img alt=""></button>`;
  dock.querySelector(".wa-profile img").src = profileImage;
  return dock;
}
