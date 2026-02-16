import { useState, useEffect, useCallback, useRef } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// CONTRACT CONFIG — swap ABI and ADDRESS after deployment
// ─────────────────────────────────────────────────────────────────────────────
const CONTRACT_ADDRESS = "0xYourDeployedContractAddress"; // ← replace after deploy

const CONTRACT_ABI = [
  // Replace "xyz" placeholder below with your real ABI after deployment
  // These match ColdChain.sol exactly
  "function shipmentCount() view returns (uint256)",
  "function getAllShipments() view returns (tuple(uint256 id,string productName,string productBatch,address creator,address currentCustodian,int256 minTempAllowed,int256 maxTempAllowed,uint256 minHumidityAllowed,uint256 maxHumidityAllowed,uint8 status,uint256 createdAt,uint256 deliveredAt,uint256 totalBreaches,bool exists)[])",
  "function createShipment(string,string,int256,int256,uint256,uint256) returns (uint256)",
  "function logSensorData(uint256,int256,uint256,int256,int256)",
  "function transferCustody(uint256,address,string,string)",
  "function markDelivered(uint256)",
  "function getReadingsCount(uint256) view returns (uint256)",
  "function getReading(uint256,uint256) view returns (tuple(uint256 timestamp,int256 temperature,uint256 humidity,int256 latitude,int256 longitude,uint8 alert,bytes32 prevHash,bytes32 readingHash))",
  "function getCustodyCount(uint256) view returns (uint256)",
  "function getCustodyRecord(uint256,uint256) view returns (tuple(address from,address to,uint256 timestamp,string location,string notes))",
  "function verifyIntegrity(uint256) view returns (bool valid,uint256 totalReadings,uint256 brokenAt)",
  "function authorizeNode(address,string)",
  "event ShipmentCreated(uint256 indexed,string,address)",
  "event SensorDataLogged(uint256 indexed,uint256,uint8)",
  "event CustodyTransferred(uint256 indexed,address,address,string)",
  "event ShipmentDelivered(uint256 indexed,uint256,uint256)",
  "event ShipmentFlagged(uint256 indexed,uint8,uint256)",
];

// ─────────────────────────────────────────────────────────────────────────────
// MOCK DATA
// ─────────────────────────────────────────────────────────────────────────────
const generateHash = () => "0x" + [...Array(64)].map(() => Math.floor(Math.random() * 16).toString(16)).join("");

const NOW = Math.floor(Date.now() / 1000);

const MOCK_SHIPMENTS = [
  {
    id: 1n, productName: "Insulin (Humalog)", productBatch: "BATCH-2025-001",
    creator: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    currentCustodian: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    minTempAllowed: 200n, maxTempAllowed: 800n,
    minHumidityAllowed: 4000n, maxHumidityAllowed: 6500n,
    status: 3, createdAt: BigInt(NOW - 86400), deliveredAt: 0n, totalBreaches: 2n, exists: true,
  },
  {
    id: 2n, productName: "Frozen Salmon Fillet", productBatch: "BATCH-2025-002",
    creator: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    currentCustodian: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    minTempAllowed: -1800n, maxTempAllowed: -1500n,
    minHumidityAllowed: 5000n, maxHumidityAllowed: 7500n,
    status: 1, createdAt: BigInt(NOW - 43200), deliveredAt: 0n, totalBreaches: 0n, exists: true,
  },
  {
    id: 3n, productName: "mRNA Vaccine Vials", productBatch: "BATCH-2025-003",
    creator: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    currentCustodian: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    minTempAllowed: -7000n, maxTempAllowed: -6000n,
    minHumidityAllowed: 3000n, maxHumidityAllowed: 5000n,
    status: 2, createdAt: BigInt(NOW - 172800), deliveredAt: BigInt(NOW - 3600), totalBreaches: 0n, exists: true,
  },
];

const buildReadings = (shipment) => {
  const minT = Number(shipment.minTempAllowed);
  const maxT = Number(shipment.maxTempAllowed);
  const count = shipment.id === 1n ? 8 : shipment.id === 2n ? 5 : 6;
  let prevHash = "0x" + "0".repeat(64);
  return Array.from({ length: count }, (_, i) => {
    const base = (minT + maxT) / 2;
    const jitter = (Math.random() - 0.5) * (maxT - minT) * 0.6;
    const forceBreach = shipment.id === 1n && (i === 3 || i === 5);
    const temp = BigInt(Math.round(forceBreach ? maxT + 120 : base + jitter));
    const alert = temp < shipment.minTempAllowed || temp > shipment.maxTempAllowed ? 1 : 0;
    const hash = generateHash();
    const r = {
      timestamp: BigInt(NOW - (count - i) * 3600),
      temperature: temp, humidity: 5500n,
      latitude: 2876543n, longitude: 7712345n,
      alert, prevHash, readingHash: hash,
    };
    prevHash = hash;
    return r;
  });
};

const MOCK_READINGS = {
  1: buildReadings(MOCK_SHIPMENTS[0]),
  2: buildReadings(MOCK_SHIPMENTS[1]),
  3: buildReadings(MOCK_SHIPMENTS[2]),
};

const MOCK_CUSTODY = {
  1: [
    { from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", timestamp: BigInt(NOW - 72000), location: "Delhi Cold Warehouse", notes: "Cold van dispatched, seals verified" },
    { from: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", to: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", timestamp: BigInt(NOW - 36000), location: "Mumbai Distribution Hub", notes: "Handed to last-mile courier" },
  ],
  2: [
    { from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", to: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", timestamp: BigInt(NOW - 28800), location: "Chennai Port Facility", notes: "Loaded into reefer container" },
  ],
  3: [
    { from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", to: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", timestamp: BigInt(NOW - 150000), location: "Hyderabad Pharma Zone", notes: "Cryogenic transfer — dry ice replenished" },
    { from: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", to: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", timestamp: BigInt(NOW - 7200), location: "Apollo Hospitals, Jubilee Hills", notes: "Final delivery confirmed" },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────
const STATUS = { 0: "Created", 1: "In Transit", 2: "Delivered", 3: "Flagged", 4: "Recalled" };
const ALERT_LABEL = ["None", "Temp Breach", "Humidity Breach", "Shock", "Door Opened"];

// ─────────────────────────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────────────────────────
const injectStyles = (dark) => {
  const id = "cc-styles";
  let el = document.getElementById(id);
  if (!el) { el = document.createElement("style"); el.id = id; document.head.appendChild(el); }
  el.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Sora:wght@300;400;500;600;700&display=swap');

    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --amber:   #c47d2f;
      --amber-l: #e8962e;
      --amber-bg:${dark ? "rgba(196,125,47,.12)" : "rgba(196,125,47,.08)"};
      --green:   #2d7a4f;
      --green-l: #38a169;
      --green-bg:${dark ? "rgba(56,161,105,.12)" : "rgba(56,161,105,.08)"};
      --red:     #c0392b;
      --red-l:   #e05252;
      --red-bg:  ${dark ? "rgba(192,57,43,.14)" : "rgba(192,57,43,.08)"};
      --slate:   ${dark ? "#94a3b8" : "#64748b"};

      /* surfaces */
      --bg:        ${dark ? "#111110" : "#f9f7f4"};
      --bg2:       ${dark ? "#181715" : "#f2efe9"};
      --surface:   ${dark ? "#1e1d1b" : "#ffffff"};
      --surface2:  ${dark ? "#252422" : "#f5f3ef"};
      --border:    ${dark ? "#2e2c29" : "#e2ddd6"};
      --border2:   ${dark ? "#3a3835" : "#d4cfc6"};

      /* text */
      --text:      ${dark ? "#e8e6e1" : "#1c1a17"};
      --text2:     ${dark ? "#a09d97" : "#6b6560"};
      --text3:     ${dark ? "#5c5a56" : "#9d9893"};

      --font-mono: 'IBM Plex Mono', monospace;
      --font-body: 'Sora', sans-serif;
      --radius: 8px;
      --shadow: ${dark ? "0 1px 3px rgba(0,0,0,.4)" : "0 1px 3px rgba(0,0,0,.08)"};
      --shadow-md: ${dark ? "0 4px 16px rgba(0,0,0,.5)" : "0 4px 16px rgba(0,0,0,.1)"};
    }

    body { background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: 14px; line-height: 1.5; }

    /* scrollbars */
    ::-webkit-scrollbar { width: 5px; height: 5px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 99px; }

    /* LAYOUT */
    .cc-layout { display: flex; height: 100vh; overflow: hidden; }
    .cc-sidebar {
      width: 224px; flex-shrink: 0;
      background: var(--surface);
      border-right: 1px solid var(--border);
      display: flex; flex-direction: column;
      overflow: hidden;
    }
    .cc-main { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
    .cc-topbar {
      height: 52px; flex-shrink: 0;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      display: flex; align-items: center;
      padding: 0 20px; gap: 12px;
    }
    .cc-content { flex: 1; overflow-y: auto; padding: 24px; }

    /* SIDEBAR */
    .cc-sidebar-head {
      padding: 16px;
      border-bottom: 1px solid var(--border);
    }
    .cc-brand {
      font-family: var(--font-mono);
      font-size: 12px; font-weight: 600;
      color: var(--text);
      display: flex; align-items: center; gap: 8px;
    }
    .cc-brand-dot {
      width: 7px; height: 7px; border-radius: 50%;
      background: var(--amber); flex-shrink: 0;
    }
    .cc-brand-sub {
      font-size: 10px; color: var(--text3);
      font-family: var(--font-mono);
      margin-top: 3px; padding-left: 15px;
    }
    .cc-nav { padding: 10px 8px; flex: 1; overflow-y: auto; }
    .cc-nav-label {
      font-size: 10px; font-weight: 600;
      color: var(--text3); font-family: var(--font-mono);
      text-transform: uppercase; letter-spacing: .08em;
      padding: 4px 8px 6px;
    }
    .cc-nav-item {
      display: flex; align-items: center; gap: 9px;
      padding: 8px 10px; border-radius: var(--radius);
      cursor: pointer; font-size: 13px; color: var(--text2);
      transition: background .15s, color .15s;
      margin-bottom: 2px;
      border: none; background: transparent; width: 100%;
      font-family: var(--font-body); text-align: left;
    }
    .cc-nav-item:hover { background: var(--surface2); color: var(--text); }
    .cc-nav-item.active { background: var(--amber-bg); color: var(--amber-l); font-weight: 500; }
    .cc-nav-icon { font-size: 14px; width: 18px; text-align: center; }

    .cc-sidebar-foot {
      padding: 12px;
      border-top: 1px solid var(--border);
    }

    /* TOPBAR ELEMENTS */
    .cc-chip {
      font-family: var(--font-mono); font-size: 11px;
      padding: 3px 9px; border-radius: 4px;
      background: var(--surface2);
      border: 1px solid var(--border);
      color: var(--text2);
      display: flex; align-items: center; gap: 5px;
    }
    .cc-chip.connected { background: var(--green-bg); border-color: var(--green-l); color: var(--green-l); }
    .cc-chip.mock { background: var(--amber-bg); border-color: var(--amber); color: var(--amber-l); }
    .cc-chip-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
    .cc-spacer { flex: 1; }

    /* BUTTONS */
    .btn {
      display: inline-flex; align-items: center; gap: 6px;
      font-family: var(--font-body); font-size: 13px;
      padding: 7px 14px; border-radius: var(--radius);
      cursor: pointer; border: none; font-weight: 500;
      transition: opacity .15s, transform .1s; line-height: 1;
      white-space: nowrap;
    }
    .btn:hover { opacity: .88; }
    .btn:active { transform: scale(.98); }
    .btn-primary { background: var(--amber); color: #fff; }
    .btn-ghost {
      background: transparent; color: var(--text2);
      border: 1px solid var(--border);
    }
    .btn-ghost:hover { border-color: var(--border2); color: var(--text); background: var(--surface2); }
    .btn-danger { background: var(--red-bg); color: var(--red-l); border: 1px solid var(--red); }
    .btn-success { background: var(--green-bg); color: var(--green-l); border: 1px solid var(--green-l); }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .btn-icon { padding: 6px 8px; }

    /* CARDS */
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
    }
    .card-head {
      padding: 14px 18px;
      border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
    }
    .card-title {
      font-size: 12px; font-weight: 600;
      color: var(--text2); font-family: var(--font-mono);
      text-transform: uppercase; letter-spacing: .07em;
    }
    .card-body { padding: 18px; }

    /* STAT CARDS */
    .stats-grid { display: grid; grid-template-columns: repeat(4,1fr); gap: 14px; margin-bottom: 20px; }
    .stat-card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 18px;
      position: relative; overflow: hidden;
    }
    .stat-card::after {
      content: ''; position: absolute; bottom: 0; left: 0;
      height: 2px; width: 100%;
    }
    .stat-card.s-amber::after { background: var(--amber); }
    .stat-card.s-green::after { background: var(--green-l); }
    .stat-card.s-red::after   { background: var(--red-l); }
    .stat-card.s-slate::after { background: var(--slate); }
    .stat-label { font-size: 11px; color: var(--text3); font-family: var(--font-mono); margin-bottom: 8px; text-transform: uppercase; letter-spacing: .06em; }
    .stat-value { font-size: 30px; font-weight: 700; font-family: var(--font-mono); line-height: 1; }
    .stat-card.s-amber .stat-value { color: var(--amber-l); }
    .stat-card.s-green .stat-value { color: var(--green-l); }
    .stat-card.s-red   .stat-value { color: var(--red-l); }
    .stat-card.s-slate .stat-value { color: var(--slate); }
    .stat-sub { font-size: 11px; color: var(--text3); margin-top: 5px; }

    /* TABLE */
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    thead tr { border-bottom: 1px solid var(--border); }
    th { font-size: 11px; font-weight: 600; color: var(--text3); font-family: var(--font-mono); text-transform: uppercase; letter-spacing: .07em; padding: 10px 14px; text-align: left; white-space: nowrap; }
    td { padding: 12px 14px; font-size: 13px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    tbody tr { transition: background .1s; cursor: pointer; }
    tbody tr:hover { background: var(--surface2); }
    tbody tr.selected { background: var(--amber-bg) !important; }
    tbody tr:last-child td { border-bottom: none; }

    /* BADGES */
    .badge {
      display: inline-flex; align-items: center; gap: 5px;
      font-size: 11px; font-weight: 600; font-family: var(--font-mono);
      padding: 2px 8px; border-radius: 3px; white-space: nowrap;
      text-transform: uppercase; letter-spacing: .05em;
    }
    .badge-dot { width: 4px; height: 4px; border-radius: 50%; background: currentColor; }
    .badge.b-amber  { background: var(--amber-bg); color: var(--amber-l); }
    .badge.b-green  { background: var(--green-bg); color: var(--green-l); }
    .badge.b-red    { background: var(--red-bg); color: var(--red-l); }
    .badge.b-slate  { background: var(--surface2); color: var(--slate); border: 1px solid var(--border); }
    .badge.b-yellow { background: rgba(214,158,46,.12); color: #d69e2e; }

    /* DETAIL PANELS */
    .detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 20px; }

    /* READINGS */
    .reading-list { display: flex; flex-direction: column; gap: 6px; max-height: 340px; overflow-y: auto; }
    .reading-item {
      display: grid; grid-template-columns: 130px 80px 60px 1fr auto;
      align-items: center; gap: 10px;
      padding: 9px 12px; border-radius: 6px;
      background: var(--surface2);
      border: 1px solid var(--border);
      font-size: 12px;
      transition: border-color .15s;
    }
    .reading-item.breach { border-color: var(--red); background: var(--red-bg); }
    .r-ts { font-family: var(--font-mono); font-size: 10px; color: var(--text3); }
    .r-temp { font-family: var(--font-mono); font-weight: 600; font-size: 13px; }
    .r-temp.ok   { color: var(--green-l); }
    .r-temp.hot  { color: var(--red-l); }
    .r-temp.cold { color: var(--amber-l); }
    .r-hum { font-family: var(--font-mono); font-size: 11px; color: var(--text3); }
    .r-hash { font-family: var(--font-mono); font-size: 10px; color: var(--text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* CUSTODY TIMELINE */
    .timeline { position: relative; padding-left: 20px; display: flex; flex-direction: column; gap: 0; }
    .timeline::before { content: ''; position: absolute; left: 5px; top: 8px; bottom: 8px; width: 1px; background: var(--border); }
    .tl-item { position: relative; padding-bottom: 20px; }
    .tl-item:last-child { padding-bottom: 0; }
    .tl-dot {
      position: absolute; left: -19px; top: 4px;
      width: 9px; height: 9px; border-radius: 50%;
      background: var(--amber); border: 2px solid var(--bg);
      box-shadow: 0 0 0 1px var(--amber);
    }
    .tl-addr { font-family: var(--font-mono); font-size: 10px; color: var(--text3); margin-bottom: 3px; }
    .tl-loc  { font-size: 13px; font-weight: 500; color: var(--text); }
    .tl-note { font-size: 12px; color: var(--text2); margin-top: 2px; }
    .tl-time { font-family: var(--font-mono); font-size: 10px; color: var(--text3); margin-top: 3px; }

    /* CHART */
    .chart-canvas { width: 100%; display: block; }

    /* INTEGRITY */
    .integrity-bar {
      display: flex; align-items: center; gap: 10px;
      padding: 12px 14px; border-radius: var(--radius);
      font-family: var(--font-mono); font-size: 12px;
      margin-top: 14px;
    }
    .integrity-bar.ok    { background: var(--green-bg); border: 1px solid var(--green-l); color: var(--green-l); }
    .integrity-bar.fail  { background: var(--red-bg);   border: 1px solid var(--red-l);   color: var(--red-l); }
    .integrity-bar.idle  { background: var(--surface2); border: 1px solid var(--border);  color: var(--text3); }

    /* FORM */
    .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
    .form-group { display: flex; flex-direction: column; gap: 5px; }
    .form-label { font-size: 11px; font-weight: 600; color: var(--text3); font-family: var(--font-mono); text-transform: uppercase; letter-spacing: .06em; }
    .form-input {
      background: var(--surface2); border: 1px solid var(--border);
      color: var(--text); font-family: var(--font-body); font-size: 13px;
      padding: 8px 11px; border-radius: 6px; outline: none;
      transition: border-color .15s;
    }
    .form-input:focus { border-color: var(--amber); }
    .form-input::placeholder { color: var(--text3); }

    /* MODAL */
    .modal-backdrop {
      position: fixed; inset: 0; background: ${dark ? "rgba(0,0,0,.7)" : "rgba(0,0,0,.4)"};
      display: flex; align-items: center; justify-content: center;
      z-index: 1000; backdrop-filter: blur(4px);
      animation: fadeIn .15s ease;
    }
    .modal {
      background: var(--surface); border: 1px solid var(--border2);
      border-radius: 12px; padding: 24px;
      width: 440px; max-width: 94vw;
      box-shadow: var(--shadow-md);
      animation: slideUp .2s cubic-bezier(.34,1.3,.64,1);
    }
    .modal-title { font-size: 15px; font-weight: 600; margin-bottom: 18px; display: flex; align-items: center; gap: 8px; }
    .modal-foot { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes slideUp { from { transform: translateY(12px) scale(.98); opacity: 0; } to { transform: none; opacity: 1; } }

    /* CONSOLE */
    .console-wrap {
      background: var(--bg); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 12px 14px;
      font-family: var(--font-mono); font-size: 11px;
      max-height: 140px; overflow-y: auto;
    }
    .log-line { padding: 1.5px 0; }
    .log-info { color: var(--amber-l); }
    .log-ok   { color: var(--green-l); }
    .log-warn { color: #d69e2e; }
    .log-err  { color: var(--red-l); }
    .log-dim  { color: var(--text3); }

    /* TOAST */
    .toast-wrap { position: fixed; bottom: 20px; right: 20px; z-index: 2000; display: flex; flex-direction: column; gap: 8px; }
    .toast {
      background: var(--surface); border: 1px solid var(--border2);
      border-radius: var(--radius); padding: 12px 16px;
      font-size: 13px; display: flex; align-items: center; gap: 9px;
      box-shadow: var(--shadow-md); min-width: 240px; max-width: 340px;
      animation: slideUp .2s cubic-bezier(.34,1.3,.64,1);
    }
    .toast.t-ok   { border-left: 3px solid var(--green-l); }
    .toast.t-err  { border-left: 3px solid var(--red-l); }
    .toast.t-warn { border-left: 3px solid var(--amber); }
    .toast.t-info { border-left: 3px solid var(--slate); }

    /* EMPTY */
    .empty { display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 40px 20px; color: var(--text3); gap: 8px; }
    .empty-icon { font-size: 28px; opacity: .5; }
    .empty-text { font-size: 13px; font-family: var(--font-mono); }

    /* UTILS */
    .mono { font-family: var(--font-mono); }
    .text-dim { color: var(--text2); }
    .text-xs  { font-size: 11px; }
    .text-sm  { font-size: 12px; }
    .flex     { display: flex; }
    .items-center { align-items: center; }
    .gap-2 { gap: 8px; }
    .gap-3 { gap: 12px; }
    .mb-3 { margin-bottom: 12px; }
    .mb-4 { margin-bottom: 16px; }
    .w-full { width: 100%; }
    .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .divider { height: 1px; background: var(--border); margin: 12px 0; }

    @media (max-width: 900px) {
      .cc-sidebar { display: none; }
      .stats-grid { grid-template-columns: 1fr 1fr; }
      .detail-grid { grid-template-columns: 1fr; }
      .reading-item { grid-template-columns: 1fr 1fr 1fr; }
    }
  `;
};

// ─────────────────────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────────────────────
const fmtTemp = (raw) => (Number(raw) / 100).toFixed(2) + "°C";
const fmtAddr = (a) => String(a).slice(0, 8) + "…" + String(a).slice(-5);
const fmtDate = (ts) => new Date(Number(ts) * 1000).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const fmtTime = (ts) => new Date(Number(ts) * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
const statusBadge = (s) => {
  const map = { 0: "b-slate", 1: "b-yellow", 2: "b-green", 3: "b-red", 4: "b-red" };
  return map[s] || "b-slate";
};

// ─────────────────────────────────────────────────────────────────────────────
// HOOKS
// ─────────────────────────────────────────────────────────────────────────────
function useToasts() {
  const [toasts, setToasts] = useState([]);
  const add = useCallback((msg, type = "info") => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500);
  }, []);
  return { toasts, add };
}

function useLogs() {
  const [logs, setLogs] = useState([
    { msg: "ColdChain Monitor — ready.", type: "dim" },
    { msg: "Connect wallet or switch to Mock Mode.", type: "dim" },
  ]);
  const ref = useRef(null);
  const add = useCallback((msg, type = "dim") => {
    const ts = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setLogs(p => [...p.slice(-80), { msg: `[${ts}] ${msg}`, type }]);
    setTimeout(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, 50);
  }, []);
  return { logs, add, ref };
}

// ─────────────────────────────────────────────────────────────────────────────
// CHART COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
function TempChart({ readings, minT, maxT, dark }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !readings.length) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.offsetWidth || 700;
    const H = 160;
    canvas.width = W * window.devicePixelRatio;
    canvas.height = H * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    canvas.style.height = H + "px";

    const temps = readings.map(r => Number(r.temperature) / 100);
    const pad = { t: 16, r: 14, b: 32, l: 44 };
    const cW = W - pad.l - pad.r;
    const cH = H - pad.t - pad.b;
    const all = [...temps, minT / 100, maxT / 100];
    const dMin = Math.min(...all) - 1.5;
    const dMax = Math.max(...all) + 1.5;
    const yP = v => pad.t + cH * (1 - (v - dMin) / (dMax - dMin));
    const xP = i => pad.l + (temps.length < 2 ? cW / 2 : i * cW / (temps.length - 1));

    ctx.clearRect(0, 0, W, H);

    // grid
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (cH / 4) * i;
      ctx.strokeStyle = dark ? "#2e2c29" : "#e2ddd6";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cW, y); ctx.stroke();
      const val = (dMax - (dMax - dMin) * i / 4).toFixed(1);
      ctx.fillStyle = dark ? "#5c5a56" : "#9d9893";
      ctx.font = "10px IBM Plex Mono";
      ctx.fillText(val + "°", 2, y + 4);
    }

    // safe zone
    const yMax = yP(maxT / 100), yMin = yP(minT / 100);
    ctx.fillStyle = dark ? "rgba(45,122,79,.1)" : "rgba(45,122,79,.07)";
    ctx.fillRect(pad.l, yMax, cW, yMin - yMax);
    [yMax, yMin].forEach(y => {
      ctx.strokeStyle = dark ? "rgba(56,161,105,.35)" : "rgba(45,122,79,.3)";
      ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + cW, y); ctx.stroke();
    });
    ctx.setLineDash([]);

    if (temps.length < 2) return;

    // area
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + cH);
    grad.addColorStop(0, dark ? "rgba(196,125,47,.3)" : "rgba(196,125,47,.2)");
    grad.addColorStop(1, "rgba(196,125,47,0)");
    ctx.beginPath();
    ctx.moveTo(xP(0), yP(temps[0]));
    for (let i = 1; i < temps.length; i++) ctx.lineTo(xP(i), yP(temps[i]));
    ctx.lineTo(xP(temps.length - 1), pad.t + cH);
    ctx.lineTo(xP(0), pad.t + cH);
    ctx.closePath(); ctx.fillStyle = grad; ctx.fill();

    // line
    ctx.beginPath();
    ctx.moveTo(xP(0), yP(temps[0]));
    for (let i = 1; i < temps.length; i++) ctx.lineTo(xP(i), yP(temps[i]));
    ctx.strokeStyle = "#c47d2f"; ctx.lineWidth = 2; ctx.stroke();

    // dots
    for (let i = 0; i < temps.length; i++) {
      const breach = temps[i] < minT / 100 || temps[i] > maxT / 100;
      ctx.beginPath();
      ctx.arc(xP(i), yP(temps[i]), breach ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = breach ? "#e05252" : "#c47d2f"; ctx.fill();
      if (breach) {
        ctx.strokeStyle = "rgba(224,82,82,.4)"; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(xP(i), yP(temps[i]), 9, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // x-labels
    ctx.fillStyle = dark ? "#5c5a56" : "#9d9893";
    ctx.font = "10px IBM Plex Mono";
    const step = Math.max(1, Math.floor(temps.length / 7));
    for (let i = 0; i < temps.length; i += step) {
      ctx.fillText(fmtTime(readings[i].timestamp), xP(i) - 16, H - 6);
    }
  }, [readings, minT, maxT, dark]);

  return <canvas ref={canvasRef} className="chart-canvas" />;
}

// ─────────────────────────────────────────────────────────────────────────────
// MODAL
// ─────────────────────────────────────────────────────────────────────────────
function Modal({ title, icon, onClose, onSubmit, children, submitLabel = "Confirm", danger = false }) {
  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-title">{icon} {title}</div>
        {children}
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onSubmit}>{submitLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────────────────────────────────────
export default function ColdChainDashboard() {
  const [dark, setDark] = useState(true);
  const [tab, setTab] = useState("dashboard");
  const [mockMode, setMockMode] = useState(true);
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddr, setWalletAddr] = useState("");
  const [networkName, setNetworkName] = useState("");
  const [contract, setContract] = useState(null);
  const [contractAddr, setContractAddr] = useState(CONTRACT_ADDRESS);

  // Data
  const [shipments, setShipments] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [readings, setReadings] = useState([]);
  const [custody, setCustody] = useState([]);
  const [integrityState, setIntegrityState] = useState(null); // null | {valid,totalReadings,brokenAt}

  // UI state
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(null);
  const [form, setForm] = useState({});

  const { toasts, add: toast } = useToasts();
  const { logs, add: log, ref: logRef } = useLogs();

  // Inject styles whenever dark mode changes
  useEffect(() => { injectStyles(dark); }, [dark]);

  // ── Load all shipments ──────────────────────────────────────────
  const loadShipments = useCallback(async () => {
    if (mockMode) {
      setShipments([...MOCK_SHIPMENTS]);
      return;
    }
    if (!contract) return;
    try {
      const data = await contract.getAllShipments();
      setShipments(data.filter(s => s.exists));
    } catch (e) { log(e.message, "err"); toast("Failed to load shipments", "err"); }
  }, [mockMode, contract]);

  useEffect(() => { loadShipments(); }, [loadShipments]);

  // ── Load detail when selection changes ─────────────────────────
  useEffect(() => {
    if (!selectedId) return;
    setIntegrityState(null);
    loadDetail(selectedId);
  }, [selectedId, shipments]);

  const loadDetail = async (id) => {
    const numId = Number(id);
    if (mockMode) {
      setReadings(MOCK_READINGS[numId] || []);
      setCustody(MOCK_CUSTODY[numId] || []);
      return;
    }
    if (!contract) return;
    try {
      const rCount = Number(await contract.getReadingsCount(id));
      const rList = await Promise.all(Array.from({ length: rCount }, (_, i) => contract.getReading(id, i)));
      setReadings(rList);
      const cCount = Number(await contract.getCustodyCount(id));
      const cList = await Promise.all(Array.from({ length: cCount }, (_, i) => contract.getCustodyRecord(id, i)));
      setCustody(cList);
    } catch (e) { log(e.message, "err"); }
  };

  // ── Wallet connection ───────────────────────────────────────────
  const connectWallet = async () => {
    if (!window.ethereum) { toast("MetaMask not found", "err"); return; }
    try {
      // Dynamically load ethers from CDN (works in browser environment)
      if (!window.ethers) {
        toast("Loading ethers.js...", "info");
        await new Promise((res, rej) => {
          const s = document.createElement("script");
          s.src = "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.umd.min.js";
          s.onload = res; s.onerror = rej;
          document.head.appendChild(s);
        });
      }
      const provider = new window.ethers.BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const _signer = await provider.getSigner();
      const addr = await _signer.getAddress();
      const net = await provider.getNetwork();
      setWalletAddr(addr);
      setNetworkName(net.name || `Chain ${net.chainId}`);
      setWalletConnected(true);
      log(`Wallet: ${addr}`, "ok");
      log(`Network: ${net.name} (${net.chainId})`, "info");
      toast("Wallet connected", "ok");
    } catch (e) { log(e.message, "err"); toast(e.message.slice(0, 70), "err"); }
  };

  const loadContract = async () => {
    if (!walletConnected) { toast("Connect wallet first", "warn"); return; }
    if (!window.ethers) { toast("ethers.js not loaded", "err"); return; }
    try {
      const provider = new window.ethers.BrowserProvider(window.ethereum);
      const _signer = await provider.getSigner();
      const _contract = new window.ethers.Contract(contractAddr, CONTRACT_ABI, _signer);
      setContract(_contract);
      setMockMode(false);
      log(`Contract loaded: ${contractAddr}`, "ok");
      toast("Contract loaded!", "ok");
      listenEvents(_contract);
    } catch (e) { log(e.message, "err"); toast("Contract load failed", "err"); }
  };

  const listenEvents = (_contract) => {
    _contract.on("ShipmentCreated", (id, name) => { log(`[Event] ShipmentCreated #${id}: ${name}`, "info"); loadShipments(); });
    _contract.on("SensorDataLogged", (id, idx, alert) => {
      const a = Number(alert);
      if (a > 0) { log(`[Event] ⚠ BREACH on #${id} — ${ALERT_LABEL[a]}`, "err"); toast(`Breach on Shipment #${id}!`, "err"); }
      else log(`[Event] Reading logged for #${id}`, "info");
      if (Number(id) === selectedId) loadDetail(id);
    });
    _contract.on("CustodyTransferred", (id, from, to, loc) => { log(`[Event] Custody #${id} → ${fmtAddr(to)} @ ${loc}`, "info"); loadShipments(); });
    _contract.on("ShipmentDelivered", (id, _, breaches) => { log(`[Event] #${id} DELIVERED — ${breaches} breaches`, "ok"); loadShipments(); });
  };

  // ── Actions ─────────────────────────────────────────────────────
  const handleCreateShipment = async () => {
    const { name, batch, minTemp, maxTemp } = form;
    if (!name || !batch || !minTemp || !maxTemp) { toast("Fill all fields", "warn"); return; }
    const minT = BigInt(Math.round(parseFloat(minTemp) * 100));
    const maxT = BigInt(Math.round(parseFloat(maxTemp) * 100));
    if (mockMode) {
      const id = MOCK_SHIPMENTS.length + 1;
      const ns = {
        id: BigInt(id), productName: name, productBatch: batch,
        creator: "0xMockOwner", currentCustodian: "0xMockOwner",
        minTempAllowed: minT, maxTempAllowed: maxT,
        minHumidityAllowed: 4000n, maxHumidityAllowed: 7000n,
        status: 0, createdAt: BigInt(Math.floor(Date.now() / 1000)),
        deliveredAt: 0n, totalBreaches: 0n, exists: true,
      };
      MOCK_SHIPMENTS.push(ns);
      MOCK_READINGS[id] = [];
      MOCK_CUSTODY[id] = [];
      setShipments([...MOCK_SHIPMENTS]);
      log(`Shipment created: ${name}`, "ok");
      toast("Shipment created", "ok");
    } else {
      try {
        setLoading(true);
        const tx = await contract.createShipment(name, batch, minT, maxT, 4000n, 8000n);
        log(`TX: ${tx.hash}`, "info");
        await tx.wait();
        log("Shipment created on-chain ✓", "ok");
        toast("Shipment created on-chain!", "ok");
        await loadShipments();
      } catch (e) { log(e.message, "err"); toast(e.reason || e.message.slice(0, 80), "err"); }
      finally { setLoading(false); }
    }
    setModalOpen(null);
  };

  const handleLogReading = async () => {
    if (!selectedId) { toast("Select a shipment first", "warn"); return; }
    const { temp, hum } = form;
    if (!temp) { toast("Enter temperature", "warn"); return; }
    const tempRaw = BigInt(Math.round(parseFloat(temp) * 100));
    const humRaw = BigInt(Math.round(parseFloat(hum || 55) * 100));
    if (mockMode) {
      const ship = MOCK_SHIPMENTS.find(s => Number(s.id) === selectedId);
      const prevList = MOCK_READINGS[selectedId] || [];
      const prev = prevList.length ? prevList[prevList.length - 1].readingHash : "0x" + "0".repeat(64);
      const hash = generateHash();
      const isBreachT = tempRaw < ship.minTempAllowed || tempRaw > ship.maxTempAllowed;
      const alert = isBreachT ? 1 : 0;
      if (isBreachT) { ship.totalBreaches = (ship.totalBreaches || 0n) + 1n; ship.status = 3; }
      const r = { timestamp: BigInt(Math.floor(Date.now() / 1000)), temperature: tempRaw, humidity: humRaw, latitude: 2876543n, longitude: 7712345n, alert, prevHash: prev, readingHash: hash };
      MOCK_READINGS[selectedId].push(r);
      setReadings([...MOCK_READINGS[selectedId]]);
      setShipments([...MOCK_SHIPMENTS]);
      log(`Reading logged — ${temp}°C ${isBreachT ? "⚠ BREACH" : "✓ OK"}`, isBreachT ? "err" : "ok");
      toast(isBreachT ? "⚠ Temperature breach detected!" : "Reading logged", isBreachT ? "err" : "ok");
    } else {
      try {
        setLoading(true);
        const tx = await contract.logSensorData(BigInt(selectedId), tempRaw, humRaw, 2876543n, 7712345n);
        log(`TX: ${tx.hash}`, "info");
        await tx.wait();
        toast("Reading logged on-chain!", "ok");
        await loadDetail(selectedId);
      } catch (e) { log(e.message, "err"); toast(e.reason || e.message.slice(0, 80), "err"); }
      finally { setLoading(false); }
    }
    setModalOpen(null);
  };

  const handleTransferCustody = async () => {
    if (!selectedId) { toast("Select a shipment", "warn"); return; }
    const { toAddr, loc, notes } = form;
    if (!toAddr || !loc) { toast("Fill required fields", "warn"); return; }
    if (mockMode) {
      const ship = MOCK_SHIPMENTS.find(s => Number(s.id) === selectedId);
      const prev = ship.currentCustodian;
      ship.currentCustodian = toAddr;
      ship.status = Math.max(ship.status, 1);
      MOCK_CUSTODY[selectedId].push({ from: prev, to: toAddr, timestamp: BigInt(Math.floor(Date.now() / 1000)), location: loc, notes: notes || "" });
      setCustody([...MOCK_CUSTODY[selectedId]]);
      setShipments([...MOCK_SHIPMENTS]);
      log(`Custody transferred → ${fmtAddr(toAddr)} @ ${loc}`, "ok");
      toast("Custody transferred", "ok");
    } else {
      try {
        setLoading(true);
        const tx = await contract.transferCustody(BigInt(selectedId), toAddr, loc, notes || "");
        await tx.wait();
        toast("Custody transferred on-chain!", "ok");
        await loadShipments(); await loadDetail(selectedId);
      } catch (e) { log(e.message, "err"); toast(e.reason || e.message.slice(0, 80), "err"); }
      finally { setLoading(false); }
    }
    setModalOpen(null);
  };

  const handleMarkDelivered = async () => {
    if (!selectedId) return;
    if (mockMode) {
      const ship = MOCK_SHIPMENTS.find(s => Number(s.id) === selectedId);
      ship.status = 2; ship.deliveredAt = BigInt(Math.floor(Date.now() / 1000));
      setShipments([...MOCK_SHIPMENTS]);
      log(`Shipment #${selectedId} marked delivered`, "ok");
      toast("Marked as delivered", "ok");
    } else {
      try {
        setLoading(true);
        const tx = await contract.markDelivered(BigInt(selectedId));
        await tx.wait();
        toast("Marked delivered on-chain!", "ok");
        await loadShipments();
      } catch (e) { log(e.message, "err"); toast(e.reason || e.message.slice(0, 80), "err"); }
      finally { setLoading(false); }
    }
    setModalOpen(null);
  };

  const handleVerifyIntegrity = async () => {
    if (!selectedId) { toast("Select a shipment", "warn"); return; }
    log(`Verifying hash chain for #${selectedId}...`, "info");
    if (mockMode) {
      const rds = MOCK_READINGS[selectedId] || [];
      let valid = true, brokenAt = 0;
      for (let i = 1; i < rds.length; i++) {
        if (rds[i].prevHash !== rds[i - 1].readingHash) { valid = false; brokenAt = i; break; }
      }
      setIntegrityState({ valid, totalReadings: rds.length, brokenAt });
      log(valid ? `Chain intact — ${rds.length} readings ✓` : `Chain BROKEN at #${brokenAt} ⚠`, valid ? "ok" : "err");
      toast(valid ? "Chain intact" : "Chain broken — tampering detected!", valid ? "ok" : "err");
    } else {
      try {
        const r = await contract.verifyIntegrity(BigInt(selectedId));
        setIntegrityState({ valid: r.valid, totalReadings: Number(r.totalReadings), brokenAt: Number(r.brokenAt) });
        log(r.valid ? `Chain intact — ${r.totalReadings} readings ✓` : `Chain BROKEN at reading #${r.brokenAt}`, r.valid ? "ok" : "err");
      } catch (e) { log(e.message, "err"); }
    }
  };

  // ── Derived stats ───────────────────────────────────────────────
  const stats = {
    total: shipments.length,
    delivered: shipments.filter(s => s.status === 2).length,
    flagged: shipments.filter(s => s.status === 3 || s.status === 4).length,
    active: shipments.filter(s => s.status === 0 || s.status === 1).length,
  };

  const selectedShipment = selectedId ? shipments.find(s => Number(s.id) === selectedId) : null;

  // ── Render ──────────────────────────────────────────────────────
  return (
    <div className="cc-layout">
      {/* ── SIDEBAR ── */}
      <aside className="cc-sidebar">
        <div className="cc-sidebar-head">
          <div className="cc-brand"><span className="cc-brand-dot" />COLDCHAIN</div>
          <div className="cc-brand-sub">Blockchain Monitor</div>
        </div>
        <nav className="cc-nav">
          <div className="cc-nav-label">Navigation</div>
          {[
            { id: "dashboard", icon: "◈", label: "Dashboard" },
            { id: "shipments", icon: "⊞", label: "Shipments" },
            { id: "analytics", icon: "⌇", label: "Analytics" },
            { id: "contract",  icon: "⛓", label: "Contract" },
          ].map(n => (
            <button key={n.id} className={`cc-nav-item ${tab === n.id ? "active" : ""}`} onClick={() => setTab(n.id)}>
              <span className="cc-nav-icon">{n.icon}</span>{n.label}
            </button>
          ))}
          <div className="divider" />
          <div className="cc-nav-label" style={{ marginTop: 4 }}>Actions</div>
          <button className="cc-nav-item" onClick={() => { setForm({}); setModalOpen("createShipment"); }}>
            <span className="cc-nav-icon">＋</span>New Shipment
          </button>
          <button className="cc-nav-item" onClick={() => { setForm({}); setModalOpen("logReading"); }}>
            <span className="cc-nav-icon">📡</span>Log Reading
          </button>
          <button className="cc-nav-item" onClick={() => { setForm({}); setModalOpen("transferCustody"); }}>
            <span className="cc-nav-icon">⇄</span>Transfer Custody
          </button>
          <button className="cc-nav-item" onClick={handleVerifyIntegrity}>
            <span className="cc-nav-icon">🔒</span>Verify Integrity
          </button>
        </nav>
        <div className="cc-sidebar-foot">
          <button className="btn btn-ghost btn-sm w-full" style={{ marginBottom: 6 }} onClick={() => setDark(d => !d)}>
            {dark ? "☀ Light Mode" : "◑ Dark Mode"}
          </button>
          <button className="btn btn-ghost btn-sm w-full" onClick={() => { setMockMode(true); setShipments([...MOCK_SHIPMENTS]); toast("Mock mode active", "warn"); log("Switched to mock mode", "warn"); }}>
            ⌥ Mock Mode
          </button>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <div className="cc-main">
        {/* TOPBAR */}
        <div className="cc-topbar">
          <span className="mono text-sm" style={{ color: "var(--text2)" }}>
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </span>
          <div className="cc-spacer" />
          {mockMode
            ? <span className="cc-chip mock"><span className="cc-chip-dot" />Mock Mode</span>
            : walletConnected
              ? <span className="cc-chip connected"><span className="cc-chip-dot" />{fmtAddr(walletAddr)} · {networkName}</span>
              : null}
          {!mockMode && !walletConnected && (
            <button className="btn btn-primary btn-sm" onClick={connectWallet}>Connect Wallet</button>
          )}
          {walletConnected && !mockMode && !contract && (
            <button className="btn btn-ghost btn-sm" onClick={loadContract}>Load Contract</button>
          )}
          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => loadShipments()} title="Refresh">↻</button>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setDark(d => !d)}>{dark ? "☀" : "◑"}</button>
        </div>

        {/* CONTENT */}
        <div className="cc-content">
          {/* ── DASHBOARD TAB ── */}
          {tab === "dashboard" && (
            <>
              {/* Stats */}
              <div className="stats-grid">
                <div className="stat-card s-amber">
                  <div className="stat-label">Total Shipments</div>
                  <div className="stat-value">{stats.total}</div>
                  <div className="stat-sub">All registered</div>
                </div>
                <div className="stat-card s-green">
                  <div className="stat-label">Delivered</div>
                  <div className="stat-value">{stats.delivered}</div>
                  <div className="stat-sub">Successfully completed</div>
                </div>
                <div className="stat-card s-red">
                  <div className="stat-label">Flagged</div>
                  <div className="stat-value">{stats.flagged}</div>
                  <div className="stat-sub">Breach detected</div>
                </div>
                <div className="stat-card s-slate">
                  <div className="stat-label">In Transit</div>
                  <div className="stat-value">{stats.active}</div>
                  <div className="stat-sub">Active shipments</div>
                </div>
              </div>

              {/* Shipments table */}
              <div className="card mb-4">
                <div className="card-head">
                  <span className="card-title">Shipment Registry</span>
                  <div className="flex gap-2">
                    <button className="btn btn-ghost btn-sm" onClick={() => { setForm({}); setModalOpen("createShipment"); }}>＋ New Shipment</button>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th><th>Product</th><th>Batch</th><th>Custodian</th>
                        <th>Temp Range</th><th>Breaches</th><th>Status</th><th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shipments.length === 0 && (
                        <tr><td colSpan={8}><div className="empty"><div className="empty-icon">⛓</div><div className="empty-text">No shipments yet</div></div></td></tr>
                      )}
                      {shipments.map(s => (
                        <tr key={Number(s.id)} className={selectedId === Number(s.id) ? "selected" : ""} onClick={() => { setSelectedId(Number(s.id)); setTab("shipments"); }}>
                          <td><span className="mono" style={{ color: "var(--amber-l)" }}>#{Number(s.id)}</span></td>
                          <td><span style={{ fontWeight: 500 }}>{s.productName}</span></td>
                          <td><span className="mono text-xs" style={{ color: "var(--text2)" }}>{s.productBatch}</span></td>
                          <td><span className="mono text-xs" style={{ color: "var(--text3)" }}>{fmtAddr(s.currentCustodian)}</span></td>
                          <td><span className="mono text-sm">{fmtTemp(s.minTempAllowed)} → {fmtTemp(s.maxTempAllowed)}</span></td>
                          <td>
                            <span className="mono" style={{ color: Number(s.totalBreaches) > 0 ? "var(--red-l)" : "var(--green-l)", fontWeight: 600 }}>
                              {Number(s.totalBreaches)}
                            </span>
                          </td>
                          <td><span className={`badge ${statusBadge(s.status)}`}><span className="badge-dot" />{STATUS[s.status]}</span></td>
                          <td><span className="mono text-xs" style={{ color: "var(--text3)" }}>{fmtDate(s.createdAt)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Console */}
              <div className="card">
                <div className="card-head">
                  <span className="card-title">// Console</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => {}}>Clear</button>
                </div>
                <div className="card-body" style={{ padding: "12px" }}>
                  <div className="console-wrap" ref={logRef}>
                    {logs.map((l, i) => <div key={i} className={`log-line log-${l.type}`}>{l.msg}</div>)}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ── SHIPMENTS / DETAIL TAB ── */}
          {tab === "shipments" && (
            <>
              {!selectedShipment ? (
                <div className="empty" style={{ marginTop: 60 }}>
                  <div className="empty-icon">⊞</div>
                  <div className="empty-text">Select a shipment from the Dashboard to inspect</div>
                  <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => setTab("dashboard")}>← Go to Dashboard</button>
                </div>
              ) : (
                <>
                  {/* Shipment header */}
                  <div className="card mb-4">
                    <div className="card-body" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="mono" style={{ color: "var(--amber-l)", fontSize: 13 }}>#{Number(selectedShipment.id)}</span>
                          <span className={`badge ${statusBadge(selectedShipment.status)}`}><span className="badge-dot" />{STATUS[selectedShipment.status]}</span>
                          {Number(selectedShipment.totalBreaches) > 0 && (
                            <span className="badge b-red">{Number(selectedShipment.totalBreaches)} breach{Number(selectedShipment.totalBreaches) > 1 ? "es" : ""}</span>
                          )}
                        </div>
                        <div style={{ fontSize: 20, fontWeight: 600 }}>{selectedShipment.productName}</div>
                        <div className="mono text-xs" style={{ color: "var(--text3)", marginTop: 3 }}>{selectedShipment.productBatch}</div>
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => { setForm({}); setModalOpen("logReading"); }}>📡 Log Reading</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => { setForm({}); setModalOpen("transferCustody"); }}>⇄ Transfer</button>
                        <button className="btn btn-success btn-sm" onClick={() => setModalOpen("confirmDeliver")}>✓ Mark Delivered</button>
                        <button className="btn btn-ghost btn-sm" onClick={handleVerifyIntegrity}>🔒 Verify</button>
                      </div>
                    </div>
                  </div>

                  {/* Details grid */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 16 }}>
                    {[
                      { label: "Allowed Range", value: `${fmtTemp(selectedShipment.minTempAllowed)} → ${fmtTemp(selectedShipment.maxTempAllowed)}` },
                      { label: "Current Custodian", value: fmtAddr(selectedShipment.currentCustodian) },
                      { label: "Created", value: fmtDate(selectedShipment.createdAt) },
                    ].map(d => (
                      <div key={d.label} className="card">
                        <div className="card-body" style={{ padding: 14 }}>
                          <div className="mono text-xs" style={{ color: "var(--text3)", marginBottom: 5, textTransform: "uppercase" }}>{d.label}</div>
                          <div className="mono" style={{ fontSize: 13, fontWeight: 500 }}>{d.value}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Temperature chart */}
                  {readings.length > 0 && (
                    <div className="card mb-4">
                      <div className="card-head">
                        <span className="card-title">Temperature History</span>
                        <span className="mono text-xs" style={{ color: "var(--text3)" }}>{readings.length} readings</span>
                      </div>
                      <div style={{ padding: "16px 18px 12px" }}>
                        <TempChart
                          readings={readings}
                          minT={Number(selectedShipment.minTempAllowed)}
                          maxT={Number(selectedShipment.maxTempAllowed)}
                          dark={dark}
                        />
                      </div>
                    </div>
                  )}

                  <div className="detail-grid">
                    {/* Readings */}
                    <div className="card">
                      <div className="card-head">
                        <span className="card-title">Sensor Readings</span>
                        <span className="mono text-xs" style={{ color: "var(--text3)" }}>{readings.length} records</span>
                      </div>
                      <div className="card-body">
                        {readings.length === 0
                          ? <div className="empty"><div className="empty-icon">📡</div><div className="empty-text">No readings yet</div></div>
                          : (
                            <div className="reading-list">
                              {[...readings].reverse().map((r, i) => {
                                const t = Number(r.temperature) / 100;
                                const minT = Number(selectedShipment.minTempAllowed) / 100;
                                const maxT = Number(selectedShipment.maxTempAllowed) / 100;
                                const breach = t < minT || t > maxT;
                                const cls = breach ? (t > maxT ? "hot" : "cold") : "ok";
                                return (
                                  <div key={i} className={`reading-item ${breach ? "breach" : ""}`}>
                                    <span className="r-ts">{fmtDate(r.timestamp)}</span>
                                    <span className={`r-temp ${cls}`}>{t.toFixed(2)}°C</span>
                                    <span className="r-hum">{(Number(r.humidity) / 100).toFixed(0)}%</span>
                                    <span className="r-hash">{String(r.readingHash).slice(0, 14)}…</span>
                                    {breach
                                      ? <span className="badge b-red text-xs">{ALERT_LABEL[Number(r.alert)]}</span>
                                      : <span className="mono text-xs" style={{ color: "var(--green-l)" }}>✓</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                      </div>
                    </div>

                    {/* Custody */}
                    <div className="card">
                      <div className="card-head">
                        <span className="card-title">Custody Chain</span>
                        <span className="mono text-xs" style={{ color: "var(--text3)" }}>{custody.length} transfers</span>
                      </div>
                      <div className="card-body">
                        {custody.length === 0
                          ? <div className="empty"><div className="empty-icon">⛓</div><div className="empty-text">No transfers yet</div></div>
                          : (
                            <div className="timeline">
                              {custody.map((c, i) => (
                                <div key={i} className="tl-item">
                                  <div className="tl-dot" />
                                  <div className="tl-addr">{fmtAddr(c.from)} → {fmtAddr(c.to)}</div>
                                  <div className="tl-loc">📍 {c.location}</div>
                                  {c.notes && <div className="tl-note">{c.notes}</div>}
                                  <div className="tl-time">{fmtDate(c.timestamp)}</div>
                                </div>
                              ))}
                            </div>
                          )}

                        {integrityState && (
                          <div className={`integrity-bar ${integrityState.valid ? "ok" : "fail"}`}>
                            {integrityState.valid
                              ? `✓ Chain intact — ${integrityState.totalReadings} readings verified`
                              : `⚠ Chain broken at reading #${integrityState.brokenAt} — tampering detected!`}
                          </div>
                        )}
                        {!integrityState && (
                          <div className="integrity-bar idle">🔒 Run integrity check to verify hash chain</div>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* ── ANALYTICS TAB ── */}
          {tab === "analytics" && (
            <div className="card">
              <div className="card-head"><span className="card-title">Analytics Overview</span></div>
              <div className="card-body">
                {shipments.length === 0
                  ? <div className="empty"><div className="empty-icon">⌇</div><div className="empty-text">No data available</div></div>
                  : (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
                        <div className="card" style={{ padding: 16 }}>
                          <div className="mono text-xs" style={{ color: "var(--text3)", marginBottom: 8, textTransform: "uppercase" }}>Breach Rate</div>
                          <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: stats.flagged > 0 ? "var(--red-l)" : "var(--green-l)" }}>
                            {stats.total > 0 ? ((stats.flagged / stats.total) * 100).toFixed(0) : 0}%
                          </div>
                          <div className="mono text-xs" style={{ color: "var(--text3)", marginTop: 4 }}>{stats.flagged} of {stats.total} shipments</div>
                        </div>
                        <div className="card" style={{ padding: 16 }}>
                          <div className="mono text-xs" style={{ color: "var(--text3)", marginBottom: 8, textTransform: "uppercase" }}>Delivery Rate</div>
                          <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: "var(--green-l)" }}>
                            {stats.total > 0 ? ((stats.delivered / stats.total) * 100).toFixed(0) : 0}%
                          </div>
                          <div className="mono text-xs" style={{ color: "var(--text3)", marginTop: 4 }}>{stats.delivered} delivered</div>
                        </div>
                      </div>
                      <div className="mono text-xs" style={{ color: "var(--text3)", marginBottom: 10, textTransform: "uppercase" }}>All Shipments — Temperature Profiles</div>
                      {shipments.map(s => {
                        const rds = mockMode ? (MOCK_READINGS[Number(s.id)] || []) : [];
                        if (!rds.length) return null;
                        return (
                          <div key={Number(s.id)} style={{ marginBottom: 20 }}>
                            <div className="flex items-center gap-2" style={{ marginBottom: 8 }}>
                              <span className="mono text-xs" style={{ color: "var(--amber-l)" }}>#{Number(s.id)}</span>
                              <span style={{ fontSize: 13, fontWeight: 500 }}>{s.productName}</span>
                              <span className={`badge ${statusBadge(s.status)}`}>{STATUS[s.status]}</span>
                            </div>
                            <TempChart readings={rds} minT={Number(s.minTempAllowed)} maxT={Number(s.maxTempAllowed)} dark={dark} />
                            <div className="divider" />
                          </div>
                        );
                      })}
                    </>
                  )}
              </div>
            </div>
          )}

          {/* ── CONTRACT TAB ── */}
          {tab === "contract" && (
            <div style={{ maxWidth: 560 }}>
              <div className="card mb-4">
                <div className="card-head"><span className="card-title">Contract Connection</span></div>
                <div className="card-body">
                  <div className="form-group mb-3">
                    <label className="form-label">Contract Address</label>
                    <input className="form-input" value={contractAddr} onChange={e => setContractAddr(e.target.value)} placeholder="0x..." />
                  </div>
                  <div className="flex gap-2">
                    <button className="btn btn-primary" onClick={connectWallet} disabled={walletConnected}>
                      {walletConnected ? `✓ ${fmtAddr(walletAddr)}` : "Connect MetaMask"}
                    </button>
                    <button className="btn btn-ghost" onClick={loadContract} disabled={!walletConnected}>Load Contract</button>
                  </div>
                  {walletConnected && (
                    <div className="integrity-bar ok" style={{ marginTop: 12 }}>
                      ✓ Connected · {networkName} · {fmtAddr(walletAddr)}
                    </div>
                  )}
                </div>
              </div>
              <div className="card">
                <div className="card-head"><span className="card-title">ABI Functions</span></div>
                <div className="card-body">
                  {CONTRACT_ABI.filter(f => !f.startsWith("event")).map((f, i) => (
                    <div key={i} style={{ padding: "6px 0", borderBottom: i < CONTRACT_ABI.length - 1 ? "1px solid var(--border)" : "none" }}>
                      <span className="mono text-xs" style={{ color: "var(--text2)" }}>{f}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── MODALS ── */}
      {modalOpen === "createShipment" && (
        <Modal title="New Shipment" icon="⊞" onClose={() => setModalOpen(null)} onSubmit={handleCreateShipment} submitLabel="Create">
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Product Name *</label>
              <input className="form-input" placeholder="e.g. Insulin Vials" value={form.name || ""} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Batch ID *</label>
              <input className="form-input" placeholder="BATCH-2025-001" value={form.batch || ""} onChange={e => setForm(p => ({ ...p, batch: e.target.value }))} />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Min Temp (°C) *</label>
              <input className="form-input" type="number" placeholder="2" value={form.minTemp || ""} onChange={e => setForm(p => ({ ...p, minTemp: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Max Temp (°C) *</label>
              <input className="form-input" type="number" placeholder="8" value={form.maxTemp || ""} onChange={e => setForm(p => ({ ...p, maxTemp: e.target.value }))} />
            </div>
          </div>
        </Modal>
      )}

      {modalOpen === "logReading" && (
        <Modal title="Log Sensor Reading" icon="📡" onClose={() => setModalOpen(null)} onSubmit={handleLogReading} submitLabel="Log">
          {!selectedId && <div className="badge b-red" style={{ marginBottom: 12 }}>⚠ Select a shipment first (from Dashboard)</div>}
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Temperature (°C) *</label>
              <input className="form-input" type="number" step="0.01" placeholder="4.50" value={form.temp || ""} onChange={e => setForm(p => ({ ...p, temp: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="form-label">Humidity (%) </label>
              <input className="form-input" type="number" step="0.1" placeholder="55.0" value={form.hum || ""} onChange={e => setForm(p => ({ ...p, hum: e.target.value }))} />
            </div>
          </div>
          {selectedShipment && (
            <div className="mono text-xs" style={{ color: "var(--text3)" }}>
              Shipment #{Number(selectedShipment.id)} · Allowed: {fmtTemp(selectedShipment.minTempAllowed)} → {fmtTemp(selectedShipment.maxTempAllowed)}
            </div>
          )}
        </Modal>
      )}

      {modalOpen === "transferCustody" && (
        <Modal title="Transfer Custody" icon="⇄" onClose={() => setModalOpen(null)} onSubmit={handleTransferCustody} submitLabel="Transfer">
          {!selectedId && <div className="badge b-red" style={{ marginBottom: 12 }}>⚠ Select a shipment first</div>}
          <div className="form-group mb-3">
            <label className="form-label">New Custodian Address *</label>
            <input className="form-input" placeholder="0x..." value={form.toAddr || ""} onChange={e => setForm(p => ({ ...p, toAddr: e.target.value }))} />
          </div>
          <div className="form-group mb-3">
            <label className="form-label">Location *</label>
            <input className="form-input" placeholder="Mumbai Distribution Hub" value={form.loc || ""} onChange={e => setForm(p => ({ ...p, loc: e.target.value }))} />
          </div>
          <div className="form-group">
            <label className="form-label">Notes</label>
            <input className="form-input" placeholder="Seals verified, temperature OK" value={form.notes || ""} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} />
          </div>
        </Modal>
      )}

      {modalOpen === "confirmDeliver" && (
        <Modal title="Confirm Delivery" icon="✓" onClose={() => setModalOpen(null)} onSubmit={() => { handleMarkDelivered(); setModalOpen(null); }} submitLabel="Mark Delivered">
          <p style={{ color: "var(--text2)", fontSize: 14 }}>
            Mark Shipment <strong>#{selectedId}</strong> as delivered? This action is permanent on the blockchain.
          </p>
        </Modal>
      )}

      {/* ── TOASTS ── */}
      <div className="toast-wrap">
        {toasts.map(t => (
          <div key={t.id} className={`toast t-${t.type}`}>
            <span>{t.type === "ok" ? "✓" : t.type === "err" ? "✗" : t.type === "warn" ? "⚠" : "ℹ"}</span>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}