(function () {
  var Droppable = window.Droppable || (window.Droppable = {});

  var ackOos = false;
  var oosCountdown = null;
  var oosTimer = null;
  var progressTimer = null;
  var displayedProgress = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function pick(obj, a, b) {
    if (!obj) return undefined;
    if (obj[a] != null) return obj[a];
    if (b && obj[b] != null) return obj[b];
    return undefined;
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

  function formatTime(date) {
    try {
      return date.toLocaleTimeString();
    } catch (e) {
      return date.toTimeString();
    }
  }

  function formatWait(seconds) {
    if (seconds == null || seconds === "") return "Calculating...";
    var n = Number(seconds);
    if (!isFinite(n)) return "Calculating...";
    if (n < 60) return "Less than a minute";
    if (n < 3600) {
      var minutes = Math.max(1, Math.round(n / 60));
      return minutes === 1 ? "1 minute" : minutes + " minutes";
    }
    return "More than an hour";
  }

  function calculatePercent(current, atJoin, isInActiveBatch) {
    if (isInActiveBatch || current === 1) return 100;
    if (current == null || atJoin == null) return 0;
    var join = Number(atJoin);
    var pos = Number(current);
    if (!isFinite(join) || !isFinite(pos) || join <= 1) return 0;
    return Math.max(0, Math.min(100, Math.round(((join - pos) / (join - 1)) * 100)));
  }

  function setProgress(percent) {
    displayedProgress = percent;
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

  function showError(message) {
    stopOosTimer();
    oosCountdown = null;
    setHidden($("queue-live"), true);
    setHidden($("queue-oos-modal"), true);
    var view = $("queue-error");
    setHidden(view, false);
    var el = $("queue-error-message");
    if (el) {
      el.textContent = "Error: " + (message || "Error loading queue data");
    }
  }

  function applyProduct(snapshot) {
    var product = pick(snapshot, "ProductInfo", "productInfo") || {};
    var image = pick(product, "Image", "image");
    var name = pick(product, "Name", "name");
    var oos = pick(product, "Oos", "oos") === true;
    var hasProduct = Boolean(image || name || pick(product, "Oos", "oos") != null);

    var column = $("queue-product");
    setHidden(column, !hasProduct);
    if (!hasProduct) return { oos: false, positionOk: false };

    var img = $("queue-product-image");
    if (img) {
      if (image) {
        img.src = image;
        img.alt = name || "Product";
        setHidden(img, false);
      } else {
        img.removeAttribute("src");
        setHidden(img, true);
      }
    }

    var nameEl = $("queue-product-name");
    if (nameEl) {
      setText(nameEl, name || "");
      nameEl.setAttribute("title", name || "");
      nameEl.classList.toggle("animate-marquee", (name || "").length > 25);
    }

    var stock = $("queue-product-stock");
    if (stock) {
      stock.textContent = oos ? "Out of Stock" : "In Stock";
      stock.classList.toggle("queue-stock--out", oos);
      stock.classList.toggle("queue-stock--in", !oos);
    }

    return { oos: oos, hasProduct: true };
  }

  function applyMessage(snapshot) {
    var message = pick(snapshot, "Message", "message");
    var wrap = $("queue-message");
    setHidden(wrap, !message);
    setText($("queue-message-text"), message || "");
  }

  function stopOosTimer() {
    if (oosTimer) {
      clearInterval(oosTimer);
      oosTimer = null;
    }
  }

  function handleOos(oos, position) {
    if (!oos || typeof position !== "number" || position === -1 || ackOos) return;

    var modal = $("queue-oos-modal");
    if (!modal || (!modal.hasAttribute("hidden") && oosCountdown != null)) return;

    setHidden(modal, false);
    oosCountdown = 20;
    setText($("queue-oos-countdown"), oosCountdown);

    stopOosTimer();
    oosTimer = setInterval(function () {
      if (oosCountdown == null) return;
      oosCountdown -= 1;
      setText($("queue-oos-countdown"), Math.max(0, oosCountdown));
      if (oosCountdown <= 0) {
        stopOosTimer();
        setHidden(modal, true);
        ackOos = true;
        showError("This product is out of stock");
      }
    }, 1000);
  }

  function applySnapshot(snapshot, updatedAt) {
    if (!snapshot) {
      showError("Error loading queue data");
      return;
    }

    var position = pick(snapshot, "Position", "position");
    var atJoin = pick(snapshot, "QueueSizeAtJoin", "queueSizeAtJoin");
    var isInActiveBatch = Boolean(pick(snapshot, "IsInActiveBatch", "isInActiveBatch"));
    var waitSeconds = pick(snapshot, "TimeUntilNextBatch", "timeUntilNextBatch");
    var total = pick(snapshot, "Total", "total");
    var current = position == null ? null : Number(position);

    var ended = current === -1 || (current == null && !isInActiveBatch);
    var percent = ended ? displayedProgress : calculatePercent(current, atJoin, isInActiveBatch);
    animateProgress(percent);

    applyMessage(snapshot);
    var product = applyProduct(snapshot);

    setHidden($("queue-ended"), !ended);
    setHidden($("queue-redirecting"), !isInActiveBatch || ended);
    setHidden($("queue-stats"), ended || isInActiveBatch);

    if (!ended && !isInActiveBatch) {
      setText($("queue-position-current"), current == null ? 0 : current);
      setText($("queue-position-at-join"), atJoin == null ? 0 : atJoin);
      setText($("queue-wait"), formatWait(waitSeconds));

      var hasTotal = total != null && total !== "";
      setHidden($("queue-total-row"), !hasTotal);
      if (hasTotal) setText($("queue-total"), total);
    }

    var stamp = updatedAt instanceof Date && !isNaN(updatedAt.getTime()) ? updatedAt : new Date();
    setText($("queue-last-updated"), formatTime(stamp));

    if (product && product.hasProduct) {
      handleOos(product.oos, current);
    }
  }

  function applyDropQuery(payload) {
    var updatedAt = payload && payload.ua ? new Date(payload.ua) : new Date();
    applySnapshot(payload, updatedAt);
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
    applyDropQuery(payload);
  };

  Droppable.onError = function (message) {
    showError(message || "Error loading queue data");
  };

  applySnapshot(Droppable.initialDropData, new Date());
})();
