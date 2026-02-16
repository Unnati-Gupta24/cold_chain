# ColdChain — Tamper-Proof Blockchain IoT Monitor

A blockchain-based cold chain monitoring system built on Ethereum (Solidity) with a React frontend. Designed for research and academic use in demonstrating how distributed ledger technology can provide tamper-proof audit trails for temperature-sensitive supply chains — pharmaceuticals, vaccines, food logistics, and similar use cases.

---

## What This System Does

Traditional cold chain monitoring relies on centralized databases that a single party controls. If a temperature breach occurs and a shipment gets rejected, there is nothing stopping a bad actor from going back and quietly editing sensor records to avoid liability. This system eliminates that possibility.

Every sensor reading is cryptographically chained to the one before it and written directly to the Ethereum blockchain. Once written, no party — not the shipper, not the logistics company, not even the contract deployer — can alter or delete it. Regulators, retailers, and auditors can independently verify the complete thermal history of any shipment by calling a single function.

---

## Repository Structure

```
├── ColdChain.sol              # Solidity smart contract (deploy this)
├── ColdChainDashboard.jsx     # React frontend (single file, no build config needed)
└── README.md                  # This file
```

---

## System Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     React Frontend                       │
│   Dashboard · Shipment Detail · Analytics · Console     │
│              (ColdChainDashboard.jsx)                    │
└──────────────────────┬──────────────────────────────────┘
                       │  ethers.js  (ABI calls)
                       ▼
┌─────────────────────────────────────────────────────────┐
│              Ethereum Blockchain (Sepolia)               │
│                                                          │
│  ┌──────────────────────────────────────────────────┐   │
│  │              ColdChainMonitor.sol                 │   │
│  │                                                   │   │
│  │  createShipment()     — register new shipment     │   │
│  │  logSensorData()      — write reading + hash      │   │
│  │  transferCustody()    — record handoff             │   │
│  │  markDelivered()      — close lifecycle           │   │
│  │  verifyIntegrity()    — validate hash chain       │   │
│  │  getAllShipments()    — batch read for dashboard  │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                       │
        (future / paper extension)
                       ▼
┌─────────────────────────────────────────────────────────┐
│                    IoT Layer (Mock)                      │
│    Raspberry Pi / ESP32 nodes pushing sensor data       │
│    via authorizedNode gateway calls                     │
└─────────────────────────────────────────────────────────┘
```

---

## Smart Contract — `ColdChain.sol`

### Core Data Structures

**Shipment** — the top-level record for each consignment:
- Product name, batch ID, creator address
- Current custodian (changes on every transfer)
- Allowed temperature and humidity range (thresholds set at creation)
- Status: `CREATED → IN_TRANSIT → DELIVERED` (or `FLAGGED` / `RECALLED`)
- Total breach count and timestamps

**SensorReading** — one data point from an IoT node:
- Temperature (stored as integer × 100 to avoid floating point — e.g. `450` = `4.50°C`)
- Humidity, latitude, longitude
- Alert type if a threshold was breached
- `prevHash` and `readingHash` — the cryptographic link to the previous reading

**CustodyRecord** — one handoff event:
- `from` and `to` addresses
- Location string and notes
- Block timestamp (immutable)

### The Hash Chain (Tamper-Proofing)

This is the core academic contribution of the system. On every `logSensorData()` call, the contract computes:

```solidity
bytes32 readingHash = keccak256(abi.encodePacked(
    _shipmentId,
    block.timestamp,
    _temperature,
    _humidity,
    _latitude,
    _longitude,
    prevHash          // ← hash of the previous reading
));
```

The `prevHash` of reading `N` is the `readingHash` of reading `N-1`. The very first reading uses `bytes32(0)` as its `prevHash`. This creates a chain where every reading is dependent on all readings before it — identical to how blocks are chained in a blockchain.

`verifyIntegrity(shipmentId)` walks this entire chain and recomputes every hash. If even a single field in a single reading were somehow altered (which is impossible on-chain, but important to demonstrate), the hash would not match and the function would return `false` along with the index of the broken link.

### Access Control

```
Owner (deployer)
  └── can authorizeNode(address, name)
  └── can revokeNode(address)

Authorized Nodes (IoT gateways)
  └── can logSensorData()

Current Custodian
  └── can transferCustody()
  └── can markDelivered()

Anyone
  └── can read all view functions (getAllShipments, getReading, etc.)
  └── can call verifyIntegrity()
```

The owner is automatically their own authorized node on deployment. IoT gateway wallets should be authorized using `authorizeNode()` after deployment.

### Functions Reference

| Function | Access | Description |
|---|---|---|
| `createShipment(name, batch, minTemp, maxTemp, minHum, maxHum)` | Anyone | Creates a new shipment record. Caller becomes initial custodian. |
| `logSensorData(shipmentId, temp, humidity, lat, lng)` | Authorized nodes | Logs one sensor reading. Auto-detects breaches. Builds hash chain. Emits alert events. |
| `transferCustody(shipmentId, newCustodian, location, notes)` | Current custodian | Records a custody handoff. Sets status to `IN_TRANSIT`. |
| `markDelivered(shipmentId)` | Current custodian | Finalizes the shipment. Sets `deliveredAt` timestamp. |
| `verifyIntegrity(shipmentId)` | Anyone (view) | Re-computes every hash in the chain. Returns `(valid, totalReadings, brokenAt)`. |
| `getAllShipments()` | Anyone (view) | Returns all shipment structs. Used by dashboard on load. |
| `getReading(shipmentId, index)` | Anyone (view) | Returns one sensor reading by index. |
| `getCustodyRecord(shipmentId, index)` | Anyone (view) | Returns one custody record by index. |
| `authorizeNode(address, name)` | Owner only | Grants an address permission to push sensor data. |
| `revokeNode(address)` | Owner only | Removes node authorization. |

### Events

The contract emits the following events which the frontend listens to in real time:

```
ShipmentCreated(shipmentId, productName, creator)
SensorDataLogged(shipmentId, readingIndex, alert)
CustodyTransferred(shipmentId, from, to, location)
ShipmentDelivered(shipmentId, timestamp, totalBreaches)
ShipmentFlagged(shipmentId, alertType, timestamp)
NodeAuthorized(node, name)
NodeRevoked(node)
```

### Temperature Encoding

Solidity does not support floating point numbers. All temperatures are stored as `int256` multiplied by 100:

| Real value | Stored as |
|---|---|
| `2.00°C` | `200` |
| `8.50°C` | `850` |
| `-18.00°C` | `-1800` |
| `-70.00°C` | `-7000` |

The frontend handles all conversion transparently (`Number(raw) / 100`).

---

## Frontend — `ColdChainDashboard.jsx`

A single-file React component with no external UI library dependencies. Styles are injected dynamically at runtime via a `<style>` tag, so the file is fully self-contained.

### Modes

**Mock Mode** (default, no wallet needed) — Runs entirely in memory with pre-seeded data representing three shipments: a pharmaceutical insulin batch with two temperature breaches, a frozen salmon shipment in transit, and an mRNA vaccine batch that has been successfully delivered. All actions (create shipment, log reading, transfer custody, verify integrity) work in mock mode and produce realistic output.

**Live Mode** — Connect MetaMask, paste the deployed contract address on the Contract tab, and click Load Contract. From that point every action sends a real transaction to the blockchain and every read is a real contract call. Real-time event listeners update the UI automatically when transactions confirm.

### Pages

**Dashboard** — Stats overview (total, delivered, flagged, active) and the full shipments table. Clicking any row navigates to Shipments detail for that entry.

**Shipments** — Deep inspection of a selected shipment: metadata summary, temperature history chart, paginated sensor readings with breach highlighting, custody timeline, and the integrity verification result panel.

**Analytics** — Breach rate and delivery rate KPIs, plus temperature charts for all shipments rendered simultaneously for comparison.

**Contract** — Wallet connection, contract address input, and a live display of every ABI function for reference.

## How a Complete Shipment Lifecycle Looks

```
1. Manufacturer calls createShipment("Insulin", "BATCH-001", 200, 800, 4000, 6500)
   → Shipment #1 created, status: CREATED, custodian: manufacturer

2. IoT gateway calls logSensorData(1, 450, 5500, lat, lng)  [4.50°C — within range]
   → Reading stored, hash chain starts, no alert

3. IoT gateway calls logSensorData(1, 920, 5500, lat, lng)  [9.20°C — BREACH]
   → Reading stored, totalBreaches++, status → FLAGGED, ShipmentFlagged event emitted

4. Manufacturer calls transferCustody(1, transporterAddress, "Delhi Hub", "Seals OK")
   → Custody record written, status → IN_TRANSIT, custodian → transporter

5. IoT gateway calls logSensorData(1, 410, 5500, lat, lng)  [4.10°C — OK]
   → Reading stored, chain continues

6. Transporter calls transferCustody(1, retailerAddress, "Mumbai", "Delivered to dock")
   → Second custody record written

7. Retailer calls markDelivered(1)
   → status → DELIVERED, deliveredAt timestamp recorded

8. Regulator calls verifyIntegrity(1)
   → Returns (true, 3, 0) — all 3 readings verified, chain intact
   → On-chain proof that no reading was altered after submission
```

---

## Paper Context — Research Angles

This implementation supports the following claims in the academic paper:

**Tamper-evidence** — The hash chain in `logSensorData()` and the `verifyIntegrity()` function provide a cryptographic proof of data integrity. Any post-hoc modification of sensor data would break the hash chain at the modified index, which is detectable by any participant without trusting any central authority.

**Decentralized audit** — Because all data lives on a public blockchain, regulators and third-party auditors can independently verify compliance without requesting records from the supply chain participants themselves. This eliminates the conflict of interest inherent in self-reported cold chain compliance.

**Chain of custody provenance** — `transferCustody()` creates an immutable, timestamped record of every handoff. Combined with sensor data, it becomes possible to pinpoint not just when a breach occurred but which custodian was responsible at that exact moment.

**Smart contract automation** — Threshold checking is enforced by the contract code itself, not by any application layer. This means alert conditions cannot be suppressed by a compromised frontend or gateway — the breach is recorded on-chain regardless of what any off-chain system does.

**Scalability note for the paper** — This implementation uses Ethereum (EVM-compatible). For production at scale, a permissioned network (Hyperledger Fabric) or Layer-2 rollup would reduce per-transaction cost significantly. The contract logic is intentionally portable and not dependent on any Ethereum-specific feature beyond `keccak256` and `block.timestamp`.

---

## Limitations and Future Work

- **IoT integration** — The current system uses mock sensor data. A production deployment would connect ESP32 or Raspberry Pi nodes to an authorized gateway wallet that calls `logSensorData()` on a polling interval.
- **Gas optimization** — Storing full strings (product names, location notes) on-chain is expensive. A production version would store content hashes on-chain and push full strings to IPFS.
- **Access control granularity** — The current model allows anyone to create shipments. A production system would restrict `createShipment()` to verified manufacturer addresses.
- **Oracle integration** — For automated compliance enforcement (e.g. auto-recall), a Chainlink oracle could trigger `markRecalled()` based on breach thresholds without human intervention.

---

## License

MIT — free to use, modify, and cite in academic work.