(() => {
  'use strict';

  if (window.parent === window) return;

  const localPlayerOrigin = /^http:\/\/(?:127\.0\.0\.1|localhost):(?:18765|18766|5173)$/;
  const connectionToken = /^[A-Za-z0-9_-]{16,128}$/;
  const cardSelector = '.bili-video-card';
  const titleSelector = '.bili-video-card__info--tit';
  const buttons = new Map();
  let connection = null;
  let contextMenu = null;
  let contextLink = null;
  let updateScheduled = false;
  let resetFrameDrop;

  function playableUrl(link) {
    let videoUrl;
    try {
      videoUrl = new URL(link.href);
    } catch {
      return null;
    }
    const match = /^\/video\/(BV[A-Za-z0-9]{10})\/?$/.exec(videoUrl.pathname);
    if (!match || videoUrl.origin !== 'https://www.bilibili.com' || videoUrl.username || videoUrl.password) {
      return null;
    }

    const url = new URL('/video/' + match[1] + '/', videoUrl.origin);
    for (const parameter of ['p', 't']) {
      const value = videoUrl.searchParams.get(parameter);
      if (value && /^\d{1,9}$/.test(value)) url.searchParams.set(parameter, value);
    }
    return url;
  }

  function selectionFrom(link) {
    const heading = link.querySelector(titleSelector);
    const title = (heading?.getAttribute('title')?.trim() || heading?.textContent)?.replace(/\s+/g, ' ').trim();
    const url = title && playableUrl(link);
    return url ? { url: url.href, title: title.slice(0, 300) } : null;
  }

  function cardSelection(target) {
    if (!(target instanceof Element)) return null;
    const link = target.closest('a[href]');
    const titleLink = link?.closest(cardSelector)?.querySelector(titleSelector)?.closest('a[href]');
    if (!link || !titleLink) return null;
    const selection = selectionFrom(titleLink);
    const clickedUrl = playableUrl(link);
    if (!selection || !clickedUrl || clickedUrl.pathname !== new URL(selection.url).pathname) return null;
    return { link, titleLink, selection: { ...selection, url: clickedUrl.href } };
  }

  function sendSelection(selection, choosePlaylist) {
    if (connection && selection) {
      window.parent.postMessage({
        type: 'music-player:select',
        token: connection.token,
        ...selection,
        choosePlaylist,
      }, connection.origin);
    }
  }

  function dismissContextMenu(restoreFocus = false) {
    if (!contextMenu) return;
    contextMenu.remove();
    contextMenu = null;
    if (restoreFocus && contextLink?.isConnected) contextLink.focus({ preventScroll: true });
    contextLink = null;
  }

  function openContextMenu(event) {
    if (!event.isTrusted || !connection || (event.shiftKey && event.button === 2)) return;
    const selected = cardSelection(event.target);
    if (!selected) return;
    const { link, selection } = selected;

    event.preventDefault();
    event.stopPropagation();
    dismissContextMenu();

    const menu = document.createElement('div');
    menu.className = 'music-player-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'B 站视频操作');
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.textContent = '加入歌单';
    item.addEventListener('click', action => {
      if (!action.isTrusted) return;
      action.preventDefault();
      action.stopPropagation();
      dismissContextMenu();
      sendSelection(selection, true);
    });

    menu.append(item);
    document.body.append(menu);
    contextMenu = menu;
    contextLink = link;

    const linkBounds = link.getBoundingClientRect();
    const anchorX = event.clientX || linkBounds.left;
    const anchorY = event.clientY || linkBounds.bottom;
    const { offsetWidth, offsetHeight } = menu;
    menu.style.left = Math.max(4, Math.min(anchorX, window.innerWidth - offsetWidth - 4)) + 'px';
    const top = anchorY >= offsetHeight + 4 ? anchorY - offsetHeight : anchorY;
    menu.style.top = Math.max(4, Math.min(top, window.innerHeight - offsetHeight - 4)) + 'px';
    item.focus({ preventScroll: true });
  }

  function enableContextMenu() {
    document.addEventListener('contextmenu', openContextMenu, true);
    document.addEventListener('pointerdown', event => {
      if (contextMenu && !contextMenu.contains(event.target)) dismissContextMenu();
    }, true);
    document.addEventListener('keydown', event => {
      if (!contextMenu) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismissContextMenu(true);
      } else if (event.key === 'Tab') {
        dismissContextMenu(true);
      }
    }, true);
    window.addEventListener('scroll', () => dismissContextMenu(), true);
    window.addEventListener('resize', () => dismissContextMenu());
    window.addEventListener('blur', () => dismissContextMenu());
  }

  function enableFrameDrop() {
    const pad = document.createElement('div');
    pad.className = 'music-player-frame-drop';
    pad.setAttribute('role', 'region');
    pad.setAttribute('aria-label', '拖到这里添加');
    pad.textContent = '拖到这里添加';
    document.body.append(pad);

    let activeDrag = null;

    function showOver(over) {
      if (pad.hasAttribute('data-over') === over) return;
      pad.toggleAttribute('data-over', over);
      pad.textContent = over ? '松开即可添加' : '拖到这里添加';
    }

    function reset() {
      activeDrag = null;
      pad.removeAttribute('data-dragging');
      showOver(false);
    }

    function start(event) {
      if (!event.isTrusted || !connection) return;
      reset();
      const selected = cardSelection(event.target);
      if (!selected || (selected.link !== selected.titleLink && !selected.link.querySelector('img, picture, video'))) return;
      activeDrag = selected;
      pad.setAttribute('data-dragging', '');
    }

    function accept(event) {
      if (!event.isTrusted || !activeDrag?.link.isConnected || !event.dataTransfer) return;
      const transfer = event.dataTransfer;
      if (transfer.effectAllowed === 'none' || transfer.effectAllowed === 'move') return;
      event.preventDefault();
      event.stopPropagation();
      transfer.dropEffect = transfer.effectAllowed === 'link' || transfer.effectAllowed === 'linkMove' ? 'link' : 'copy';
      showOver(true);
    }

    document.addEventListener('dragstart', start, true);
    document.addEventListener('dragend', event => {
      if (event.isTrusted) reset();
    }, true);
    window.addEventListener('pagehide', reset);
    pad.addEventListener('dragenter', accept);
    pad.addEventListener('dragover', accept);
    pad.addEventListener('dragleave', () => showOver(false));
    pad.addEventListener('drop', event => {
      if (!event.isTrusted || !activeDrag?.link.isConnected) return;
      event.preventDefault();
      event.stopPropagation();
      const { selection } = activeDrag;
      reset();
      sendSelection(selection, false);
    });
    return reset;
  }

  function addButton(link) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'music-player-native-add';
    button.textContent = '加入曲目';
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (event.isTrusted) sendSelection(selectionFrom(link), false);
    });
    link.after(button);
    return button;
  }

  function updateCards() {
    const links = new Set();
    for (const heading of document.querySelectorAll(titleSelector)) {
      const link = heading.closest('a[href]');
      if (link && selectionFrom(link)) links.add(link);
    }

    for (const [link, button] of buttons) {
      if (!links.has(link) || button.previousElementSibling !== link) {
        button.remove();
        buttons.delete(link);
      }
    }
    for (const link of links) {
      if (!buttons.has(link)) buttons.set(link, addButton(link));
    }
  }

  function scheduleCardUpdate() {
    if (updateScheduled) return;
    updateScheduled = true;
    requestAnimationFrame(() => {
      updateScheduled = false;
      updateCards();
    });
  }

  const observer = new MutationObserver(scheduleCardUpdate);
  window.addEventListener('message', event => {
    const command = event.data;
    if (!event.isTrusted || event.source !== window.parent || !localPlayerOrigin.test(event.origin)
      || command?.type !== 'music-player:connect' || typeof command.token !== 'string'
      || !connectionToken.test(command.token)) return;

    if (!connection) {
      observer.observe(document.body, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'],
      });
      enableContextMenu();
      resetFrameDrop = enableFrameDrop();
      scheduleCardUpdate();
    } else if (command.token !== connection.token) {
      dismissContextMenu();
      resetFrameDrop();
    }
    connection = { origin: event.origin, token: command.token };
    window.parent.postMessage({ type: 'music-player:ready', token: connection.token, contextMenu: true, directAdd: true, inFrameDrop: true }, connection.origin);
  });
})();
