// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ColdChainMonitor
 * @dev Tamper-proof cold chain monitoring system
 * Each shipment has an immutable log of sensor readings, custody transfers, and alerts.
 * Deploy on Sepolia testnet.
 */
contract ColdChainMonitor {

    // ─── Enums ────────────────────────────────────────────────────
    enum ShipmentStatus { CREATED, IN_TRANSIT, DELIVERED, FLAGGED, RECALLED }
    enum AlertType     { NONE, TEMP_BREACH, HUMIDITY_BREACH, SHOCK_DETECTED, DOOR_OPENED }

    // ─── Structs ──────────────────────────────────────────────────
    struct SensorReading {
        uint256 timestamp;
        int256  temperature;   // in Celsius × 100 (e.g., -450 = -4.50°C)
        uint256 humidity;      // percentage × 100
        int256  latitude;      // × 1e6
        int256  longitude;     // × 1e6
        AlertType alert;
        bytes32 prevHash;      // hash of previous reading — tamper chain
        bytes32 readingHash;   // hash of this reading
    }

    struct CustodyRecord {
        address from;
        address to;
        uint256 timestamp;
        string  location;
        string  notes;
    }

    struct Shipment {
        uint256     id;
        string      productName;
        string      productBatch;
        address     creator;
        address     currentCustodian;
        int256      minTempAllowed;   // × 100
        int256      maxTempAllowed;   // × 100
        uint256     minHumidityAllowed; // × 100
        uint256     maxHumidityAllowed; // × 100
        ShipmentStatus status;
        uint256     createdAt;
        uint256     deliveredAt;
        uint256     totalBreaches;
        bool        exists;
    }

    // ─── State ────────────────────────────────────────────────────
    uint256 public shipmentCount;

    mapping(uint256 => Shipment)        public shipments;
    mapping(uint256 => SensorReading[]) private readings;       // shipmentId → readings
    mapping(uint256 => CustodyRecord[]) private custodyChain;   // shipmentId → transfers
    mapping(address => bool)            public authorizedNodes; // IoT nodes
    mapping(address => string)          public nodeNames;

    address public owner;

    // ─── Events ───────────────────────────────────────────────────
    event ShipmentCreated(uint256 indexed shipmentId, string productName, address creator);
    event SensorDataLogged(uint256 indexed shipmentId, uint256 readingIndex, AlertType alert);
    event CustodyTransferred(uint256 indexed shipmentId, address from, address to, string location);
    event ShipmentDelivered(uint256 indexed shipmentId, uint256 timestamp, uint256 totalBreaches);
    event ShipmentFlagged(uint256 indexed shipmentId, AlertType reason, uint256 timestamp);
    event NodeAuthorized(address indexed node, string name);
    event NodeRevoked(address indexed node);

    // ─── Modifiers ────────────────────────────────────────────────
    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    modifier onlyAuthorized() {
        require(authorizedNodes[msg.sender] || msg.sender == owner, "Not authorized node");
        _;
    }

    modifier shipmentExists(uint256 _id) {
        require(shipments[_id].exists, "Shipment does not exist");
        _;
    }

    modifier onlyCustodian(uint256 _id) {
        require(shipments[_id].currentCustodian == msg.sender || msg.sender == owner, "Not current custodian");
        _;
    }

    // ─── Constructor ──────────────────────────────────────────────
    constructor() {
        owner = msg.sender;
        authorizedNodes[msg.sender] = true;
        nodeNames[msg.sender] = "Contract Owner";
    }

    // ─── Node Management ──────────────────────────────────────────

    function authorizeNode(address _node, string calldata _name) external onlyOwner {
        authorizedNodes[_node] = true;
        nodeNames[_node] = _name;
        emit NodeAuthorized(_node, _name);
    }

    function revokeNode(address _node) external onlyOwner {
        authorizedNodes[_node] = false;
        emit NodeRevoked(_node);
    }

    // ─── Shipment Creation ────────────────────────────────────────

    function createShipment(
        string  calldata _productName,
        string  calldata _productBatch,
        int256  _minTemp,
        int256  _maxTemp,
        uint256 _minHumidity,
        uint256 _maxHumidity
    ) external returns (uint256) {
        shipmentCount++;
        uint256 id = shipmentCount;

        shipments[id] = Shipment({
            id:                  id,
            productName:         _productName,
            productBatch:        _productBatch,
            creator:             msg.sender,
            currentCustodian:    msg.sender,
            minTempAllowed:      _minTemp,
            maxTempAllowed:      _maxTemp,
            minHumidityAllowed:  _minHumidity,
            maxHumidityAllowed:  _maxHumidity,
            status:              ShipmentStatus.CREATED,
            createdAt:           block.timestamp,
            deliveredAt:         0,
            totalBreaches:       0,
            exists:              true
        });

        emit ShipmentCreated(id, _productName, msg.sender);
        return id;
    }

    // ─── Sensor Data Logging ──────────────────────────────────────

    function logSensorData(
        uint256 _shipmentId,
        int256  _temperature,
        uint256 _humidity,
        int256  _latitude,
        int256  _longitude
    ) external onlyAuthorized shipmentExists(_shipmentId) {
        Shipment storage s = shipments[_shipmentId];
        require(
            s.status == ShipmentStatus.CREATED || s.status == ShipmentStatus.IN_TRANSIT,
            "Shipment not active"
        );

        // Detect alert
        AlertType alert = AlertType.NONE;
        if (_temperature < s.minTempAllowed || _temperature > s.maxTempAllowed) {
            alert = AlertType.TEMP_BREACH;
            s.totalBreaches++;
            if (s.status != ShipmentStatus.FLAGGED) {
                s.status = ShipmentStatus.FLAGGED;
                emit ShipmentFlagged(_shipmentId, alert, block.timestamp);
            }
        } else if (_humidity < s.minHumidityAllowed || _humidity > s.maxHumidityAllowed) {
            alert = AlertType.HUMIDITY_BREACH;
            s.totalBreaches++;
        }

        // Build tamper-proof hash chain
        bytes32 prevHash = readings[_shipmentId].length > 0
            ? readings[_shipmentId][readings[_shipmentId].length - 1].readingHash
            : bytes32(0);

        bytes32 readingHash = keccak256(abi.encodePacked(
            _shipmentId,
            block.timestamp,
            _temperature,
            _humidity,
            _latitude,
            _longitude,
            prevHash
        ));

        readings[_shipmentId].push(SensorReading({
            timestamp:   block.timestamp,
            temperature: _temperature,
            humidity:    _humidity,
            latitude:    _latitude,
            longitude:   _longitude,
            alert:       alert,
            prevHash:    prevHash,
            readingHash: readingHash
        }));

        uint256 index = readings[_shipmentId].length - 1;
        emit SensorDataLogged(_shipmentId, index, alert);
    }

    // ─── Custody Transfer ─────────────────────────────────────────

    function transferCustody(
        uint256 _shipmentId,
        address _newCustodian,
        string  calldata _location,
        string  calldata _notes
    ) external shipmentExists(_shipmentId) onlyCustodian(_shipmentId) {
        Shipment storage s = shipments[_shipmentId];
        require(s.status != ShipmentStatus.DELIVERED, "Already delivered");

        address prev = s.currentCustodian;
        s.currentCustodian = _newCustodian;
        s.status = ShipmentStatus.IN_TRANSIT;

        custodyChain[_shipmentId].push(CustodyRecord({
            from:      prev,
            to:        _newCustodian,
            timestamp: block.timestamp,
            location:  _location,
            notes:     _notes
        }));

        emit CustodyTransferred(_shipmentId, prev, _newCustodian, _location);
    }

    // ─── Mark Delivered ───────────────────────────────────────────

    function markDelivered(uint256 _shipmentId)
        external
        shipmentExists(_shipmentId)
        onlyCustodian(_shipmentId)
    {
        Shipment storage s = shipments[_shipmentId];
        require(s.status != ShipmentStatus.DELIVERED, "Already delivered");
        s.status = ShipmentStatus.DELIVERED;
        s.deliveredAt = block.timestamp;
        emit ShipmentDelivered(_shipmentId, block.timestamp, s.totalBreaches);
    }

    // ─── Integrity Verification ───────────────────────────────────

    /**
     * @dev Verifies the entire hash chain for a shipment.
     * Returns true only if no reading was tampered with.
     */
    function verifyIntegrity(uint256 _shipmentId)
        external
        view
        shipmentExists(_shipmentId)
        returns (bool valid, uint256 totalReadings, uint256 brokenAt)
    {
        SensorReading[] storage rds = readings[_shipmentId];
        totalReadings = rds.length;

        for (uint256 i = 0; i < rds.length; i++) {
            bytes32 expectedPrev = i == 0 ? bytes32(0) : rds[i - 1].readingHash;
            if (rds[i].prevHash != expectedPrev) {
                return (false, totalReadings, i);
            }
            bytes32 expectedHash = keccak256(abi.encodePacked(
                _shipmentId,
                rds[i].timestamp,
                rds[i].temperature,
                rds[i].humidity,
                rds[i].latitude,
                rds[i].longitude,
                rds[i].prevHash
            ));
            if (rds[i].readingHash != expectedHash) {
                return (false, totalReadings, i);
            }
        }
        return (true, totalReadings, 0);
    }

    // ─── View Functions ───────────────────────────────────────────

    function getReadingsCount(uint256 _shipmentId) external view returns (uint256) {
        return readings[_shipmentId].length;
    }

    function getReading(uint256 _shipmentId, uint256 _index)
        external
        view
        shipmentExists(_shipmentId)
        returns (SensorReading memory)
    {
        require(_index < readings[_shipmentId].length, "Index out of bounds");
        return readings[_shipmentId][_index];
    }

    function getLatestReading(uint256 _shipmentId)
        external
        view
        shipmentExists(_shipmentId)
        returns (SensorReading memory)
    {
        require(readings[_shipmentId].length > 0, "No readings yet");
        return readings[_shipmentId][readings[_shipmentId].length - 1];
    }

    function getCustodyCount(uint256 _shipmentId) external view returns (uint256) {
        return custodyChain[_shipmentId].length;
    }

    function getCustodyRecord(uint256 _shipmentId, uint256 _index)
        external
        view
        shipmentExists(_shipmentId)
        returns (CustodyRecord memory)
    {
        require(_index < custodyChain[_shipmentId].length, "Index out of bounds");
        return custodyChain[_shipmentId][_index];
    }

    function getAllShipments() external view returns (Shipment[] memory) {
        Shipment[] memory result = new Shipment[](shipmentCount);
        for (uint256 i = 1; i <= shipmentCount; i++) {
            result[i - 1] = shipments[i];
        }
        return result;
    }
}
