/*
  Viridian Carbon queue runtime.

  Droppable's root.js polls the queue status and calls the hooks this file registers on window.Droppable:
    - Droppable.onDropDataUpdated(payload): each successful status update
    - Droppable.onError(message): a failed update (root.js stops polling on 400/404/410)
  root.js also provides Droppable.stop() and handles the redirect when it's the visitor's turn.

  The page is rendered from the same data on the server, so this only keeps it current. Behaviour follows the
  original Droppable queue page.
*/
(function () {
  var Droppable = window.Droppable || (window.Droppable = {});

  var OOS_COUNTDOWN_SECONDS = 20;

  var ackOos = false;
  var oosCountdown = null;
  var oosTimer = null;
  var progressTimer = null;
  // A final error (the product sold out and the visitor didn't stay): later updates no longer change the page.
  var terminalError = false;

  function $(id) {
    return document.getElementById(id);
  }

  function setHidden(el, hidden) {
    if (!el) return;
    if (hidden) el.setAttribute("hidden", "");
    else el.removeAttribute("hidden");
  }

  function setText(el, value) {
    if (!el) return;
    el.textContent = value == null ? "" : String(value);
  }

  function toNumber(value) {
    if (value == null || value === "") return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function formatTime(date) {
    try {
      return date.toLocaleTimeString();
    } catch (e) {
      return date.toTimeString();
    }
  }

  // Same as the original page's calculateEstimatedWaitTime (one person per second).
  function estimatedWait(position) {
    if (position == null || position <= 0) return "Unknown";

    var seconds = position;
    if (seconds < 60) return "Less than a minute";

    if (seconds < 3600) {
      var minutes = Math.ceil(seconds / 60);
      return "About " + minutes + " minute" + (minutes === 1 ? "" : "s");
    }

    var hours = Math.floor(seconds / 3600);
    var remaining = Math.ceil((seconds % 3600) / 60);
    if (remaining === 60) {
      return "About " + (hours + 1) + " hour" + (hours + 1 === 1 ? "" : "s");
    }
    if (remaining === 0) {
      return "About " + hours + " hour" + (hours === 1 ? "" : "s");
    }
    return "About " + hours + " hour" + (hours === 1 ? "" : "s") + " and " + remaining + " minute" + (remaining === 1 ? "" : "s");
  }

  // 100 at the front of the line (or admitted / ended), otherwise progress since joining.
  function calculatePercent(current, atJoin, isInActiveBatch, ended) {
    if (ended || isInActiveBatch || current === 1) return 100;
    if (current == null || atJoin == null || atJoin <= 1) return 0;
    var percent = Math.round(((atJoin - current) / (atJoin - 1)) * 100);
    return isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  }

  function setProgress(percent) {
    var fg = $("queue-progress-fg");
    if (fg) fg.setAttribute("stroke-dasharray", percent * 2.51 + " 251");
    setText($("queue-progress-percent"), percent + "%");
  }

  function animateProgress(percent) {
    if (progressTimer) clearTimeout(progressTimer);
    progressTimer = setTimeout(function () {
      setProgress(percent);
    }, 100);
  }

  function stopOosTimer() {
    if (oosTimer) {
      clearInterval(oosTimer);
      oosTimer = null;
    }
  }

  function showError(message) {
    stopOosTimer();
    oosCountdown = null;
    setHidden($("queue-oos-modal"), true);
    setHidden($("queue-live"), true);
    setHidden($("queue-error"), false);
    setText($("queue-error-message"), "Error: " + (message || "Error loading queue data"));
  }

  function hideError() {
    setHidden($("queue-error"), true);
    setHidden($("queue-live"), false);
  }

  function applyProduct(product) {
    product = product || {};
    var image = product.image || "";
    var name = product.name || "";
    var oos = product.oos === true;

    var img = $("queue-product-image");
    if (img) {
      if (image) {
        if (img.getAttribute("src") !== image) img.setAttribute("src", image);
        setHidden(img, false);
      } else {
        img.removeAttribute("src");
        setHidden(img, true);
      }
    }

    var nameEl = $("queue-product-name");
    if (nameEl) {
      setText(nameEl, name);
      nameEl.setAttribute("title", name);
      nameEl.classList.toggle("animate-marquee", name.length > 25);
    }

    var stock = $("queue-product-stock");
    if (stock) {
      stock.textContent = oos ? "Out of Stock" : "In Stock";
      stock.classList.toggle("queue-stock--out", oos);
      stock.classList.toggle("queue-stock--in", !oos);
    }

    return oos;
  }

  function applyMessage(message) {
    setHidden($("queue-message"), !message);
    setText($("queue-message-text"), message || "");
  }

  // The original page warned once when the visitor's product sold out while they were in line, then gave up
  // after a few seconds unless they chose to stay.
  function handleOos(oos, position) {
    if (!oos || position == null || position === -1 || ackOos) return;

    var modal = $("queue-oos-modal");
    if (!modal || oosCountdown != null) return;

    oosCountdown = OOS_COUNTDOWN_SECONDS;
    setText($("queue-oos-countdown"), oosCountdown);
    setHidden(modal, false);

    stopOosTimer();
    oosTimer = setInterval(function () {
      if (oosCountdown == null) return;
      oosCountdown -= 1;
      setText($("queue-oos-countdown"), Math.max(0, oosCountdown));
      if (oosCountdown <= 0) {
        stopOosTimer();
        setHidden(modal, true);
        ackOos = true;
        terminalError = true;
        if (typeof Droppable.stop === "function") Droppable.stop();
        showError("This product is out of stock");
      }
    }, 1000);
  }

  function applySnapshot(payload) {
    if (!payload || terminalError) return;

    hideError();

    var current = toNumber(payload.position);
    var atJoin = toNumber(payload.queueSizeAtJoin);
    var total = toNumber(payload.total);
    var isInActiveBatch = payload.isInActiveBatch === true;
    var ended = payload.ended === true || current === -1;

    animateProgress(calculatePercent(current, atJoin, isInActiveBatch, ended));
    applyMessage(payload.message);
    var oos = applyProduct(payload.productInfo);

    setHidden($("queue-ended"), !ended);
    setHidden($("queue-stats"), ended);

    if (!ended) {
      setText($("queue-position-current"), current || 0);
      setText($("queue-position-at-join"), atJoin || 0);
      setText($("queue-total"), total || 0);
      setText($("queue-wait"), estimatedWait(current || 0));
    }

    setText($("queue-last-updated"), formatTime(new Date()));

    handleOos(oos, current);
  }

  var ok = $("queue-oos-ok");
  if (ok) {
    ok.addEventListener("click", function () {
      ackOos = true;
      oosCountdown = null;
      stopOosTimer();
      setHidden($("queue-oos-modal"), true);
    });
  }

  Droppable.onDropDataUpdated = function (payload) {
    applySnapshot(payload);
  };

  Droppable.onError = function (message) {
    if (terminalError) return;
    showError(message || "Error loading queue data");
  };

  // The server already rendered this state; re-apply it so client-only parts (last updated time, the
  // out-of-stock warning) are filled in. Without initial data, keep the server render and wait for root.js.
  if (Droppable.initialDropData) {
    applySnapshot(Droppable.initialDropData);
  } else {
    setText($("queue-last-updated"), formatTime(new Date()));
  }
})();
