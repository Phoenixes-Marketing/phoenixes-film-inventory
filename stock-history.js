(() => {
  "use strict";
  const dialog = document.getElementById("stock-history");
  const find = (selector) => dialog.querySelector(selector);
  const chart = find("#history-chart");
  const caption = find("#history-caption");
  const period = find("#history-period");
  const stats = find("#warehouse-stats");
  const from = find("#warehouse-from");
  const to = find("#warehouse-to");
  const dayMs = 86_400_000;
  const iso = (date) => date.toISOString().slice(0, 10);
  const utc = (day) => new Date(day + "T00:00:00Z");
  const display = (day) => day.replaceAll("-", "/");
  const shortDay = (day) => display(day.slice(5));
  let code = "";
  let observations = new Map();
  let slots = [];
  let item;
  let help = "";
  let selectedPoint = "";
  let loading;

  function loadHistory() {
    if (window.FILM_STOCK_HISTORY) return Promise.resolve(window.FILM_STOCK_HISTORY);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "./stock-history-data.js";
        script.onload = () => resolve(window.FILM_STOCK_HISTORY);
        script.onerror = () => reject(new Error("history unavailable"));
        document.head.append(script);
      }).finally(() => { loading = null; });
    }
    return loading;
  }

  function monthsBefore(end, months) {
    const start = new Date(end);
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - months);
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(end.getUTCDate(), lastDay));
    return start;
  }

  function limits() {
    const end = utc(window.FILM_STOCK_HISTORY.dates.at(-1));
    return [iso(monthsBefore(end, Number(period.value))), iso(end)];
  }

  function selectOption(button) {
    for (const option of button.parentElement.querySelectorAll("button")) {
      option.setAttribute("aria-pressed", String(option === button));
    }
  }

  function showWarehouseStats() {
    const bars = find("#warehouse-bars");
    const totalLabel = find("#warehouse-total");
    const rangeLabel = find("#warehouse-range");
    const message = find("#warehouse-message");
    bars.replaceChildren();
    totalLabel.textContent = rangeLabel.textContent = message.textContent = "";
    const daily = window.FILM_CYCLES?.daily;
    if (!daily || !to.max) {
      message.textContent = "尚未取得每日出貨資料。";
      return;
    }

    const preset = stats.querySelector('[data-range][aria-pressed="true"]').dataset.range;
    const custom = preset === "custom";
    find("#warehouse-dates").hidden = !custom;
    if (!custom) {
      const end = utc(to.max);
      const first = preset === "30d" ? new Date(+end - 29 * dayMs)
        : new Date(+monthsBefore(end, Number(preset)) + dayMs);
      from.value = iso(first) < from.min ? from.min : iso(first);
      to.value = to.max;
      if (iso(first) < from.min) message.textContent = "僅統計已有資料的日期。";
    }
    const start = from.value, end = to.value;
    if (custom) rangeLabel.textContent = `可查 ${display(from.min)} – ${display(to.max)}`;
    if (!from.validity.valid || !to.validity.valid || !start || !end) {
      message.textContent = "請在可查範圍內選擇起訖日期。";
      return;
    }
    if (start > end) {
      message.textContent = "起始日期不可晚於結束日期。";
      return;
    }
    if (!custom) rangeLabel.textContent = `${display(start)} – ${display(end)}`;
    const all = stats.querySelector('[data-scope="all"]').getAttribute("aria-pressed") === "true";
    const codes = all ? data.items.map(row => row.code) : [code];
    const totals = Object.fromEntries(data.warehouseOrder.map(name => [name, 0]));
    const last = +utc(end);
    for (let tick = +utc(start); tick <= last; tick += dayMs) {
      const day = iso(new Date(tick));
      for (const product of codes) {
        const amounts = daily[day]?.[product];
        if (!amounts) {
          message.textContent = `${display(day)} 出貨資料不完整，請縮小查詢區間。`;
          return;
        }
        for (const [name, qty] of Object.entries(amounts)) {
          totals[name] += qty;
        }
      }
    }
    const ranked = Object.entries(totals).filter(([, qty]) => qty > 0)
      .map(([name, qty]) => [name, Number(qty.toFixed(8))])
      .sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((sum, [, qty]) => sum + qty, 0);
    totalLabel.textContent = `總出貨量 ${formatNumber(total)} 卷`;
    if (!total) {
      message.textContent = "這段期間沒有出貨。";
      return;
    }
    bars.innerHTML = ranked.map(([name, qty]) => {
      const share = qty * 100 / total;
      const label = escapeHtml(data.warehouseLabels?.[name] || name);
      return `<li class="${qty === ranked[0][1] ? "is-leading" : ""}">
        <span>${label}</span>
        <span class="warehouse-track" aria-hidden="true"><i style="width:${share}%"></i></span>
        <strong>${formatNumber(qty)} 卷</strong>
        <span class="warehouse-share">${share < 0.05 ? "&lt;0.1" : share.toFixed(1)}%</span>
      </li>`;
    }).join("");
  }

  function resetWarehouseStats() {
    const dates = Object.keys(window.FILM_CYCLES?.daily || {}).sort();
    from.min = to.min = dates[0] || "";
    from.max = to.max = dates.at(-1) || "";
    selectOption(stats.querySelector('[data-scope="item"]'));
    selectOption(stats.querySelector('[data-range="30d"]'));
    showWarehouseStats();
  }

  function metric(label, value, unit, note) {
    return `<div><span>${label}</span><strong>${value}<em>${unit}</em></strong><small>${note}</small></div>`;
  }

  function showAdvice() {
    const source = window.FILM_CYCLES;
    const cycle = source?.items?.[code];
    const stock = item.visibleTotal;
    const usage = cycle?.net30;
    const rate = usage / 30;
    const usable = rate > 0;
    const coverage = usable ? Math.floor(Math.max(0, stock) / rate) : null;
    find("#history-metrics").innerHTML =
      metric("目前庫存", formatNumber(stock), "卷", "五倉合計") +
      metric("近 30 天用量", usage == null ? "—" : formatNumber(usage), usage == null ? "" : "卷", "銷貨扣銷退") +
      metric("現貨約可用", coverage == null ? "—" : coverage > 365 ? "逾一年" : formatNumber(coverage),
        coverage != null && coverage <= 365 ? "天" : "", usable ? "按近 30 天速度" : "近期用量不足以估算");
    const stockDate = window.FILM_STOCK_HISTORY.dates.at(-1);
    find("#history-source").textContent = "庫存截至 " + display(stockDate) +
      (cycle ? "　用量截至 " + display(source.through) : "　缺進銷明細");
    const recentStart = source ? iso(new Date(utc(source.through).getTime() - 29 * dayMs)) : "";
    const wasOut = [...observations].some(([day, qty]) => recentStart && day >= recentStart && day <= source.through && qty === 0);
    find("#order-note").textContent = wasOut ? "近 30 天曾缺貨，出貨量可能低估需求。" : "";
    const input = find("#cycle-days");
    const days = input.valueAsNumber;
    const buy = Math.max(0, Math.ceil(Number((rate * days - stock).toFixed(8))));
    find("#cycle-result").textContent = !usable ? "暫無法估算" : input.value && input.validity.valid ?
      (buy ? "約補 " + formatNumber(buy) + " 卷" : "目前庫存已足夠") : "";
    find("#cycle-rules").textContent = "近 30 天日均用量 × 備貨天數 − 現貨，向上取整卷。試算按現貨估算，未計在途量和交期。";
  }

  function detailRows({ week, qty, shipment }) {
    const amounts = window.FILM_CYCLES?.byWarehouse?.[week]?.[code];
    const warehouses = data.warehouseOrder
      .filter(name => amounts?.[name] > 0)
      .sort((a, b) => amounts[b] - amounts[a]);
    const sum = warehouses.reduce((total, name) => total + amounts[name], 0);
    const stock = qty == null ? "" : formatNumber(qty);
    const total = shipment == null ? "" : formatNumber(shipment);
    const date = display(week);
    if (!warehouses.length || shipment == null || Math.abs(sum - shipment) > 1e-6) {
      // Earlier exports may have totals only. Never infer warehouses from stock changes.
      return `<tr><td>${date}</td><td>${stock}</td><td>${shipment > 0 ? "無明細" : ""}</td><td>${total}</td></tr>`;
    }

    const multiple = warehouses.length > 1;
    const span = multiple ? warehouses.length + 1 : 1;
    const shared = `<td rowspan="${span}">${date}</td><td rowspan="${span}">${stock}</td>`;
    const rows = warehouses.map((name, i) => {
      const label = escapeHtml(data.warehouseLabels?.[name] || name);
      return `<tr>${i === 0 ? shared : ""}<td>${label}</td><td>${formatNumber(amounts[name])}</td></tr>`;
    });
    if (multiple) rows.push(`<tr class="history-total"><td>合計</td><td>${total}</td></tr>`);
    return rows.join("");
  }

  function render() {
    const [start, end] = limits();
    const weeks = new Map();
    const first = utc(start);
    first.setUTCDate(first.getUTCDate() - (first.getUTCDay() + 6) % 7);
    const shipped = window.FILM_CYCLES?.weekly;
    for (let tick = first.getTime(); tick <= utc(end); tick += 7 * dayMs) {
      const week = iso(new Date(tick));
      weeks.set(week, { week, qty: null, shipment: week >= start ? shipped?.[week]?.[code] : undefined });
    }
    for (const [date, qty] of observations) {
      if (qty == null || date < start || date > end) continue;
      const monday = utc(date);
      monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
      Object.assign(weeks.get(iso(monday)), { date, qty });
    }
    slots = [...weeks.values()];
    const hasData = slots.some(p => p.qty != null || p.shipment != null);
    selectedPoint = "";
    help = "點綠色圓點查看庫存卷數。出貨明細未涵蓋整週時，藍柱留白。";
    caption.textContent = help;
    find("#history-detail").hidden = !hasData;
    find(".history-plot").hidden = !hasData;
    find("tbody").innerHTML = slots.filter(p => p.qty != null || p.shipment != null)
      .reverse().map(detailRows).join("");
    find(".history-table-scroll").scrollTop = 0;
    find("#history-status").textContent = hasData ? "" : "此區間尚無紀錄。";
    find("#history-body").hidden = false;
    draw();
  }

  function draw() {
    if (!dialog.open || find("#history-body").hidden || !slots.length) return;
    const w = chart.clientWidth, h = chart.clientHeight;
    if (!w || !h) return;
    chart.classList.toggle("dense", slots.length > 40);
    chart.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const values = [0, ...slots.flatMap(p => [p.qty, p.shipment]).filter(q => q != null)];
    const low = Math.min(...values), high = Math.max(...values);
    const rough = Math.max(high - low, Math.max(1, Math.abs(low) * 0.1)) / 3;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].find((n) => n * magnitude >= rough) * magnitude;
    const floor = Math.floor(low / step) * step;
    const ceiling = Math.max(floor + step, Math.ceil(high / step) * step);
    const left = 43, right = w - 15, top = 18, bottom = h - 28;
    const spacing = (right - left) / slots.length;
    const x = (i) => left + (i + 0.5) * spacing;
    const y = (q) => bottom - (q - floor) * (bottom - top) / (ceiling - floor);
    let markup = '<text x="4" y="12">卷</text>';
    const levels = Math.round((ceiling - floor) / step);
    for (let n = 0; n <= levels; n++) {
      const qty = floor + n * step, py = y(qty);
      markup += `<line class="chart-grid" x1="${left}" x2="${right}" y1="${py}" y2="${py}"/><text x="${left - 6}" y="${py + 4}" text-anchor="end">${formatNumber(qty)}</text>`;
    }
    const ticks = Math.min(slots.length, w < 420 ? 4 : 7);
    for (let n = 0; n < ticks; n++) {
      const i = Math.round(n * (slots.length - 1) / Math.max(1, ticks - 1));
      const label = shortDay(slots[i].week);
      const align = n === 0 ? "start" : n === ticks - 1 ? "end" : "middle";
      markup += `<text x="${x(i)}" y="${h - 6}" text-anchor="${align}">${label}</text>`;
    }
    let segments = "", dots = "", hits = "", bars = "";
    let previous;
    slots.forEach((p, i) => {
      const px = x(i), barWidth = Math.min(20, spacing * 0.67);
      if (p.shipment != null) {
        const height = Math.max(1.5, y(0) - y(p.shipment));
        bars += `<rect class="shipment-bar" data-point="${i}" x="${px - barWidth / 2}" y="${y(0) - height}" width="${barWidth}" height="${height}"><title>出貨 ${formatNumber(p.shipment)} 卷</title></rect>`;
      }
      if (p.qty == null) return;
      const py = y(p.qty);
      if (previous) {
        const color = p.qty > previous.qty ? " is-rising" : "";
        segments += `<line class="chart-line${color}" x1="${previous.x}" y1="${previous.y}" x2="${px}" y2="${py}"/>`;
      }
      previous = { x: px, y: py, qty: p.qty };
      dots += `<circle class="chart-dot" cx="${px}" cy="${py}" r="${slots.length > 40 ? 1.8 : 3.7}"/>`;
      const label = `${display(p.date)} 庫存 ${formatNumber(p.qty)} 卷`;
      hits += `<circle class="chart-hit" data-point="${i}" role="button" tabindex="0" aria-label="${label}" cx="${px}" cy="${py}" r="${slots.length > 40 ? 5 : 8}"><title>${label}</title></circle>`;
    });
    chart.innerHTML = markup + bars + segments + dots + hits;
  }

  async function open(trigger) {
    const selected = data.items.find((row) => row.code === trigger.dataset.historyCode);
    if (!selected) return;
    item = selected;
    code = selected.code;
    slots = [];
    find("#history-name").textContent = item.name;
    find("#history-code").textContent = code;
    find("#history-body").hidden = true;
    find("#history-detail").open = false;
    find("#history-status").textContent = "載入庫存紀錄中…";
    dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const dataSet = await loadHistory();
      if (code !== selected.code || !dialog.open) return;
      const values = dataSet.items[code] || [];
      observations = new Map(dataSet.dates.map((day, i) => [day, values[i]]));
      find("#advice-basis").open = false;
      find("#cycle-days").value = "";
      period.value = "3";
      showAdvice();
      resetWarehouseStats();
      render();
    } catch {
      find("#history-status").textContent = "庫存紀錄未載入，請關閉後重試。";
    }
  }

  document.getElementById("content").addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-history-code]");
    if (trigger) open(trigger);
  });
  find(".history-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  find("#cycle-days").addEventListener("input", showAdvice);
  period.addEventListener("change", render);
  stats.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    selectOption(button);
    showWarehouseStats();
  });
  stats.addEventListener("input", showWarehouseStats);
  function showPoint(event) {
    const hit = event.target.closest("[data-point]");
    if (!hit) return;
    const point = slots[Number(hit.dataset.point)];
    const stock = point.qty == null ? "" : "　" + shortDay(point.date) + " 庫存 " + formatNumber(point.qty) + " 卷";
    const shipment = point.shipment == null ? "" : "　出貨 " + formatNumber(point.shipment) + " 卷";
    const label = shortDay(point.week) + " 當週" + stock + shipment;
    if (event.type !== "pointerover") selectedPoint = label;
    caption.textContent = label;
  }
  chart.addEventListener("pointerover", showPoint);
  chart.addEventListener("click", showPoint);
  chart.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    showPoint(event);
  });
  chart.addEventListener("pointerleave", () => { caption.textContent = selectedPoint || help; });
  new ResizeObserver(draw).observe(chart);
})();
