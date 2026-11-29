# FairTicket

Event tickets that can't be copied or scalped. Each ticket is an NFT on the blockchain:
only the real owner can enter, resale is capped at 110%, and fans get refunds if an event is cancelled.

- **Live website:** https://fairticket-taupe.vercel.app
- **Contract on Ethereum Sepolia:** [`0xf90e36a5fb7Be6Fb137FDD5e47dD8bB7Ca2BDC1c`](https://sepolia.etherscan.io/address/0xf90e36a5fb7Be6Fb137FDD5e47dD8bB7Ca2BDC1c)
- **Report:** [FairTicket_Report.pdf](FairTicket_Report.pdf) (also as `.docx`)
- **Slides:** [FairTicket_Presentation.pptx](FairTicket_Presentation.pptx)

## Project structure

```
assignemt_5/
├── contracts/                        ← blockchain code (Hardhat 3 + Solidity)
│   ├── contracts/FairTicket.sol      ← the smart contract: all the rules
│   ├── test/FairTicket.ts            ← 35 tests: every rule and every attack
│   ├── scripts/dev-setup.ts          ← local demo: deploy + demo events + export to web
│   ├── scripts/export-web.ts         ← copy ABI + testnet address to web after deploying
│   ├── ignition/modules/             ← deployment script for Base Sepolia
│   └── hardhat.config.ts
│
└── web/                              ← website (Next.js + viem)
    ├── app/
    │   ├── page.tsx                  ← Events: browse and buy
    │   ├── tickets/page.tsx          ← My tickets: entry QR, resell, refund
    │   ├── resale/page.tsx           ← Resale market
    │   ├── organizer/page.tsx        ← Organizer + platform dashboard
    │   └── gate/page.tsx             ← Gate scanner for staff
    ├── components/                   ← header, QR code, buttons, notifications
    └── lib/
        ├── config.ts                 ← which chain + contract address
        ├── contract.ts               ← reading from the blockchain
        ├── wallet.tsx                ← wallet connection (test accounts or MetaMask)
        ├── hooks.ts                  ← useChainData (read) and useSend (write)
        ├── qr.ts                     ← signed entry QR codes
        ├── errors.ts                 ← contract errors → readable messages
        └── generated/                ← ABI + addresses (created by the scripts)
```

## Run it on your computer

You need three terminals.

```bash
# Terminal 1: local blockchain (keep it running)
cd contracts
npm install            # first time only
npm run node

# Terminal 2: deploy the contract and create demo events (run again after restarting the node)
cd contracts
npm run dev:setup

# Terminal 3: the website
cd web
npm install            # first time only
npm run dev
```

Open http://localhost:3000.

### Demo roles

On the local chain there's no MetaMask. The **"Acting as"** menu (top right) switches between test accounts:
Platform, Organizer, Alice, Bob, Carol, Gate staff.
**Each browser tab remembers its own role**, so open one tab as Alice and another as Gate staff.

### Demo script

1. **Alice**: Events → buy a Cup Final ticket.
2. **Alice**: My tickets → *Show entry QR code* → *Copy code*.
3. **Gate staff** (new tab): Gate → paste the code → *Check* → green **Welcome!**
4. Check the same code again → red **Already used**.
5. **Alice**: buy a second ticket, copy its code, press **+1 hour** in the footer, check it at the gate → **QR code expired** (a screenshot doesn't work).
6. **Alice**: try to sell it for 0.005 ETH → blocked. Sell for 0.00055 ETH (110%) → listed.
7. **Bob** (new tab): Resale → *Buy*.
8. Alice's code for that ticket → **Not the owner**. Bob's code → **Welcome!**
9. **Organizer**: cancel an event → fans see *Claim refund*.
10. Footer **+7 days** → Organizer → *Release ticket money* → *Withdraw*.

The footer's time buttons only exist on the local chain. They move the blockchain's clock forward for the demo.

### Testing the camera scanner

Phone cameras only work on secure (https) pages, and `localhost` counts as secure. On one computer:
show the QR code on your phone or a second screen and use the laptop webcam on the Gate page,
or use *Copy code* + paste. After deploying (https), phones work as both ticket and scanner.

## The rules (enforced by the contract, nobody can bypass them)

| Rule | Value |
|---|---|
| Who can create events | Only organizers approved by the platform |
| Max tickets per wallet (first sale) | Set by the organizer per event |
| Resale price cap | 110% of face value, and never above 0.001 ETH |
| Largest payment | 0.001 ETH: a higher ticket price is rejected (test ETH is scarce) |
| Resale closes | 1 hour before the event |
| Normal NFT transfers | Blocked: tickets only move through `buyTicket` / `buyResale` |
| Platform fee | 2% of every sale |
| Organizer resale fee | 5% of every resale |
| Ticket money | Held by the contract until the event starts |
| Event cancelled | Every holder can claim a face-value refund |
| QR code at the gate | Signed by the owner's wallet, valid for 2 minutes |
| Ticket expiry | 1 day after the event starts |

## Contract commands

Run from `contracts/`:

```bash
npx hardhat test               # run all tests
npx hardhat test --gas-stats   # tests + gas cost of each function
```

## Deploying to Sepolia (the course's way: Remix + MetaMask)

MetaMask signs the deployment. The private key never leaves MetaMask.

1. `contracts/remix/FairTicket.sol` is a Remix-ready copy of the contract (regenerate it with
   `npm run export:remix` after changing the contract).
2. In Remix, create `contracts/FairTicket.sol` and paste that file in.
3. **Solidity compiler**: version **0.8.34**, open **Advanced Configurations**, tick **Optimization** (200 runs).
   Without optimization the contract is 26,167 bytes, above Ethereum's 24,576-byte limit, and can't be deployed.
4. **Deploy & run transactions**: Environment **Browser Extension (MetaMask)**, network Sepolia,
   Account = your registered address, contract **FairTicket**, Value 0 → **Deploy** → confirm in MetaMask.
5. Put the new contract address into `web/lib/generated/deployments.json` under `"11155111"`.
6. Run the website against Sepolia: copy `web/.env.example` to `web/.env.local`,
   set `NEXT_PUBLIC_CHAIN=sepolia`, then `npm run dev` in `web/`.
7. On the website, connect MetaMask with the deploying account → **Organizer** page →
   approve your own address as organizer (Remix doesn't do this step automatically).

The same contract also works on Base Sepolia (`NEXT_PUBLIC_CHAIN=baseSepolia`), a faster and cheaper network.
