// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";

/// @title FairTicket
/// @notice Event tickets as NFTs.
///         - A ticket can't be copied: only the wallet that owns it can enter.
///         - Resale happens only inside this contract, capped at 110% of face value.
///         - No payment to this contract can be larger than 0.001 ETH.
///         - The organizer and the platform earn a fee on every resale.
///         - At the gate, the owner signs a fresh QR code, and the contract checks it.
///         - Ticket money is held until the event starts. If the event is cancelled,
///           every ticket holder can claim a refund.
///
/// Roles:
///   Platform  = contract owner. Approves organizers, receives platform fees.
///   Organizer = creates events, chooses gate staff, receives ticket money.
///   Fan       = buys, resells and uses tickets.
///   Staff     = scans tickets at the gate for one event.
contract FairTicket is ERC721Enumerable, Ownable, ReentrancyGuard, EIP712 {
    using EnumerableSet for EnumerableSet.UintSet;

    // ─────────────────────────────── Rules ───────────────────────────────
    // "BPS" = basis points. 10,000 bps = 100%, so 200 bps = 2%.

    uint256 public constant BPS = 10_000;
    uint256 public constant PLATFORM_FEE_BPS = 200; //          2% to the platform, on every sale
    uint256 public constant ORGANIZER_RESALE_FEE_BPS = 500; //  5% to the organizer, on every resale
    uint256 public constant RESALE_CAP_BPS = 11_000; //         resale price <= 110% of face value
    uint256 public constant MAX_PAYMENT = 0.001 ether; //       no payment above 0.001 ETH (test ETH is scarce)
    uint256 public constant RESALE_CUTOFF = 1 hours; //         no resale in the last hour before start
    uint256 public constant QR_VALIDITY = 2 minutes; //         a signed QR code expires after this
    uint256 public constant MAX_CLOCK_SKEW = 1 minutes; //      allowance for phone clocks running fast
    uint256 public constant TICKET_EXPIRY = 1 days; //          tickets can't be used 1 day after start

    /// The exact message a fan's wallet signs for the gate (EIP-712 "typed data").
    bytes32 private constant CHECK_IN_TYPEHASH = keccak256("CheckIn(uint256 ticketId,uint256 timestamp)");

    // ─────────────────────────────── Data ────────────────────────────────

    struct EventInfo {
        address organizer;
        string name;
        string venue;
        uint64 startTime; //   unix timestamp (seconds)
        uint256 price; //      face value, in wei
        uint32 maxTickets;
        uint32 maxPerWallet; // anti-bot limit for the first sale
        uint32 sold;
        bool cancelled;
        bool fundsReleased; // true after ticket money was paid out to the organizer
    }

    struct Ticket {
        uint256 eventId;
        bool used; // true after the gate checks it in
    }

    mapping(address => bool) public isApprovedOrganizer;

    uint256 public eventCount; // event ids are 1, 2, 3, ...
    mapping(uint256 eventId => EventInfo) private _events;

    uint256 private _lastTicketId; // ticket ids are 1, 2, 3, ...
    mapping(uint256 ticketId => Ticket) private _tickets;

    mapping(uint256 eventId => mapping(address buyer => uint256)) public boughtCount;
    mapping(uint256 eventId => mapping(address staff => bool)) public isGateStaff;

    mapping(uint256 ticketId => uint256) public listingPrice; // 0 = not for sale
    EnumerableSet.UintSet private _listedTickets; //            all tickets currently for sale

    /// Ticket money held by the contract until the event starts (so refunds are possible).
    mapping(uint256 eventId => uint256) public eventEscrow;

    /// Money waiting to be withdrawn. Sales never send ETH directly;
    /// each person withdraws their own balance ("pull payments", a standard safety pattern).
    mapping(address => uint256) public pendingWithdrawals;

    // ────────────────────────── Events (logs) ────────────────────────────
    // The website listens to these to update the screen.

    event OrganizerApproved(address indexed organizer, bool approved);
    event EventCreated(uint256 indexed eventId, address indexed organizer, string name, uint256 price, uint32 maxTickets, uint64 startTime);
    event GateStaffUpdated(uint256 indexed eventId, address indexed staff, bool allowed);
    event TicketBought(uint256 indexed ticketId, uint256 indexed eventId, address indexed buyer, uint256 price);
    event TicketListed(uint256 indexed ticketId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed ticketId);
    event TicketResold(uint256 indexed ticketId, address indexed seller, address indexed buyer, uint256 price);
    event CheckedIn(uint256 indexed ticketId, uint256 indexed eventId, address indexed staff);
    event EventCancelled(uint256 indexed eventId);
    event RefundClaimed(uint256 indexed ticketId, address indexed holder, uint256 amount);
    event FundsReleased(uint256 indexed eventId, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);

    // ────────────────────────────── Errors ───────────────────────────────
    // Each error is a reason the website can show to the user.

    error NotApprovedOrganizer();
    error NotEventOrganizer();
    error InvalidEventDetails();
    error EventNotFound();
    error EventAlreadyStarted();
    error EventNotStarted();
    error EventIsCancelled();
    error EventNotCancelled();
    error FundsAlreadyReleased();
    error TicketExpired();
    error SoldOut();
    error WalletLimitReached();
    error WrongPayment(uint256 expected, uint256 sent);
    error NotTicketOwner();
    error TicketAlreadyUsed();
    error InvalidPrice();
    error PriceAboveCap(uint256 cap);
    error PriceAboveMax(uint256 max);
    error ResaleClosed();
    error NotListed();
    error CannotBuyOwnTicket();
    error NotGateStaff();
    error QrCodeExpired();
    error NotSignedByOwner();
    error TransfersDisabled();
    error NothingToWithdraw();
    error WithdrawFailed();

    /// The account that deploys the contract becomes the platform (owner).
    constructor() ERC721("FairTicket", "FTIX") Ownable(msg.sender) EIP712("FairTicket", "1") {}

    // ───────────────────────────── Platform ──────────────────────────────

    /// Only verified organizers can create events, so nobody can sell tickets for a fake match.
    function setOrganizer(address organizer, bool approved) external onlyOwner {
        isApprovedOrganizer[organizer] = approved;
        emit OrganizerApproved(organizer, approved);
    }

    // ───────────────────────────── Organizer ─────────────────────────────

    function createEvent(
        string calldata name,
        string calldata venue,
        uint64 startTime,
        uint256 price,
        uint32 maxTickets,
        uint32 maxPerWallet
    ) external returns (uint256 eventId) {
        if (!isApprovedOrganizer[msg.sender]) revert NotApprovedOrganizer();
        if (bytes(name).length == 0 || startTime <= block.timestamp || maxTickets == 0 || maxPerWallet == 0) {
            revert InvalidEventDetails();
        }
        // A ticket costs at most 0.001 ETH, so no payment to this contract is ever bigger.
        if (price > MAX_PAYMENT) revert PriceAboveMax(MAX_PAYMENT);

        eventId = ++eventCount;
        _events[eventId] = EventInfo({
            organizer: msg.sender,
            name: name,
            venue: venue,
            startTime: startTime,
            price: price,
            maxTickets: maxTickets,
            maxPerWallet: maxPerWallet,
            sold: 0,
            cancelled: false,
            fundsReleased: false
        });

        emit EventCreated(eventId, msg.sender, name, price, maxTickets, startTime);
    }

    /// Add (allowed = true) or remove (allowed = false) a gate staff wallet for one event.
    function setGateStaff(uint256 eventId, address staff, bool allowed) external {
        if (_getEvent(eventId).organizer != msg.sender) revert NotEventOrganizer();
        isGateStaff[eventId][staff] = allowed;
        emit GateStaffUpdated(eventId, staff, allowed);
    }

    /// Cancel an event before it starts. Ticket holders can then claim refunds.
    /// The platform can also cancel, e.g. if an organizer turns out to be a scammer.
    function cancelEvent(uint256 eventId) external {
        EventInfo storage e = _getEvent(eventId);
        if (msg.sender != e.organizer && msg.sender != owner()) revert NotEventOrganizer();
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp >= e.startTime) revert EventAlreadyStarted();

        e.cancelled = true;
        emit EventCancelled(eventId);
    }

    /// Once the event has started, the held ticket money is paid out:
    /// 2% to the platform, the rest to the organizer. Anyone can trigger this.
    function releaseFunds(uint256 eventId) external {
        EventInfo storage e = _getEvent(eventId);
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp < e.startTime) revert EventNotStarted();
        if (e.fundsReleased) revert FundsAlreadyReleased();

        e.fundsReleased = true;
        uint256 amount = eventEscrow[eventId];
        eventEscrow[eventId] = 0;

        uint256 platformFee = (amount * PLATFORM_FEE_BPS) / BPS;
        pendingWithdrawals[owner()] += platformFee;
        pendingWithdrawals[e.organizer] += amount - platformFee;
        emit FundsReleased(eventId, amount);
    }

    // ───────────────────────── Fans: first sale ──────────────────────────

    function buyTicket(uint256 eventId) external payable returns (uint256 ticketId) {
        EventInfo storage e = _getEvent(eventId);
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp >= e.startTime) revert EventAlreadyStarted();
        if (e.sold >= e.maxTickets) revert SoldOut();
        if (boughtCount[eventId][msg.sender] >= e.maxPerWallet) revert WalletLimitReached();
        if (msg.value != e.price) revert WrongPayment(e.price, msg.value);

        e.sold += 1;
        boughtCount[eventId][msg.sender] += 1;
        ticketId = ++_lastTicketId;
        _tickets[ticketId] = Ticket({eventId: eventId, used: false});

        // The money is held by the contract until the event starts (see releaseFunds).
        eventEscrow[eventId] += msg.value;

        _mint(msg.sender, ticketId);
        emit TicketBought(ticketId, eventId, msg.sender, msg.value);
    }

    // ──────────────────────────── Fans: resale ───────────────────────────

    /// The highest price a ticket may be resold for: 110% of face value, but never more than 0.001 ETH.
    function resaleCap(uint256 ticketId) public view returns (uint256) {
        uint256 cap = (_events[_tickets[ticketId].eventId].price * RESALE_CAP_BPS) / BPS;
        return cap < MAX_PAYMENT ? cap : MAX_PAYMENT;
    }

    /// Resale closes 1 hour before the event starts, or when the event is cancelled.
    function isResaleOpen(uint256 eventId) public view returns (bool) {
        EventInfo storage e = _getEvent(eventId);
        return !e.cancelled && block.timestamp + RESALE_CUTOFF < e.startTime;
    }

    function listForResale(uint256 ticketId, uint256 price) external {
        if (ownerOf(ticketId) != msg.sender) revert NotTicketOwner();
        Ticket storage t = _tickets[ticketId];
        if (t.used) revert TicketAlreadyUsed();
        if (!isResaleOpen(t.eventId)) revert ResaleClosed();
        if (price == 0) revert InvalidPrice();
        uint256 cap = resaleCap(ticketId);
        if (price > cap) revert PriceAboveCap(cap);

        listingPrice[ticketId] = price;
        _listedTickets.add(ticketId);
        emit TicketListed(ticketId, msg.sender, price);
    }

    function cancelListing(uint256 ticketId) external {
        if (ownerOf(ticketId) != msg.sender) revert NotTicketOwner();
        if (listingPrice[ticketId] == 0) revert NotListed();
        _removeListing(ticketId);
        emit ListingCancelled(ticketId);
    }

    /// Payment and ticket transfer happen in ONE transaction.
    /// If any check fails, everything is cancelled, so nobody can lose money.
    function buyResale(uint256 ticketId) external payable {
        uint256 price = listingPrice[ticketId];
        if (price == 0) revert NotListed();
        Ticket storage t = _tickets[ticketId];
        if (!isResaleOpen(t.eventId)) revert ResaleClosed();
        // Exact amount required: if the seller changes the price while the buyer's
        // transaction is on its way, the purchase fails instead of charging more.
        if (msg.value != price) revert WrongPayment(price, msg.value);
        address seller = ownerOf(ticketId);
        if (msg.sender == seller) revert CannotBuyOwnTicket();

        _removeListing(ticketId);

        // Split the money: 2% platform, 5% organizer, the rest to the seller.
        uint256 platformFee = (price * PLATFORM_FEE_BPS) / BPS;
        uint256 organizerFee = (price * ORGANIZER_RESALE_FEE_BPS) / BPS;
        pendingWithdrawals[owner()] += platformFee;
        pendingWithdrawals[_events[t.eventId].organizer] += organizerFee;
        pendingWithdrawals[seller] += price - platformFee - organizerFee;

        _transfer(seller, msg.sender, ticketId);
        emit TicketResold(ticketId, seller, msg.sender, price);
    }

    // ───────────────────────────── Gate staff ────────────────────────────

    /// Called by the gate scanner after reading the fan's QR code.
    /// The QR code holds (ticketId, timestamp, signature), signed by the fan's wallet.
    function checkIn(uint256 ticketId, uint256 timestamp, bytes calldata signature) external {
        address holder = ownerOf(ticketId); // reverts if the ticket doesn't exist
        Ticket storage t = _tickets[ticketId];
        EventInfo storage e = _events[t.eventId];

        if (!isGateStaff[t.eventId][msg.sender]) revert NotGateStaff();
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp > e.startTime + TICKET_EXPIRY) revert TicketExpired();
        if (t.used) revert TicketAlreadyUsed();
        // Old QR codes (screenshots) are rejected.
        if (block.timestamp > timestamp + QR_VALIDITY || timestamp > block.timestamp + MAX_CLOCK_SKEW) {
            revert QrCodeExpired();
        }
        // The QR code must be signed by the CURRENT owner of the ticket.
        // SignatureChecker works for normal wallets and for smart-contract wallets.
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(CHECK_IN_TYPEHASH, ticketId, timestamp)));
        if (!SignatureChecker.isValidSignatureNow(holder, digest, signature)) revert NotSignedByOwner();

        t.used = true;
        if (listingPrice[ticketId] != 0) _removeListing(ticketId);
        emit CheckedIn(ticketId, t.eventId, msg.sender);
    }

    // ─────────────────────── Refunds and withdraw ────────────────────────

    /// If the event was cancelled, the current holder gets the face value back.
    /// The ticket is destroyed (burned) so it can't be refunded twice.
    function claimRefund(uint256 ticketId) external {
        if (ownerOf(ticketId) != msg.sender) revert NotTicketOwner();
        uint256 eventId = _tickets[ticketId].eventId;
        EventInfo storage e = _events[eventId];
        if (!e.cancelled) revert EventNotCancelled();

        if (listingPrice[ticketId] != 0) _removeListing(ticketId);
        eventEscrow[eventId] -= e.price;
        pendingWithdrawals[msg.sender] += e.price;
        delete _tickets[ticketId];
        _burn(ticketId);
        emit RefundClaimed(ticketId, msg.sender, e.price);
    }

    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0; // set to zero BEFORE sending (prevents re-entrancy attacks)
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert WithdrawFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ──────────────────────── Read-only helpers ──────────────────────────
    // Reading is free. The website uses these to show data.

    function getEvent(uint256 eventId) external view returns (EventInfo memory) {
        return _getEvent(eventId);
    }

    function getTicket(uint256 ticketId) external view returns (Ticket memory) {
        _requireOwned(ticketId); // reverts if the ticket doesn't exist
        return _tickets[ticketId];
    }

    function getListedTickets() external view returns (uint256[] memory) {
        return _listedTickets.values();
    }

    // ───────────────────── Blocking normal transfers ─────────────────────
    // Normal NFTs can be sent to anyone, at any price, outside any rules.
    // FairTicket tickets can't: they only move through buyTicket and buyResale.

    /// @dev OpenZeppelin calls _update for every mint and transfer. `auth` is zero for our
    ///      internal _mint/_transfer, and non-zero for the public transferFrom/safeTransferFrom.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (auth != address(0)) revert TransfersDisabled();
        return super._update(to, tokenId, auth);
    }

    /// Approvals are disabled too, so outside NFT marketplaces can't list tickets.
    function approve(address, uint256) public pure override(ERC721, IERC721) {
        revert TransfersDisabled();
    }

    function setApprovalForAll(address, bool) public pure override(ERC721, IERC721) {
        revert TransfersDisabled();
    }

    // ───────────────────────────── Internal ──────────────────────────────

    function _getEvent(uint256 eventId) private view returns (EventInfo storage e) {
        if (eventId == 0 || eventId > eventCount) revert EventNotFound();
        return _events[eventId];
    }

    function _removeListing(uint256 ticketId) private {
        delete listingPrice[ticketId];
        _listedTickets.remove(ticketId);
    }
}
