import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViem],

  // Same compiler as the course (Remix, Homework 3): 0.8.34.
  solidity: {
    version: "0.8.34",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },

  networks: {
    // Sepolia: the free test version of Ethereum (chain id 11155111). Used for the course.
    // The course deploys with Remix + MetaMask instead (see README), so this is optional.
    // It needs a private key in the encrypted keystore: npx hardhat keystore set SEPOLIA_PRIVATE_KEY
    sepolia: {
      type: "http",
      chainType: "l1",
      url: "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },

    // Base Sepolia: the free test version of Base (chain id 84532). For later: faster and cheaper.
    // The private key is NOT stored in this file. Save it once with:
    //   npx hardhat keystore set BASE_SEPOLIA_PRIVATE_KEY
    baseSepolia: {
      type: "http",
      chainType: "op",
      url: "https://sepolia.base.org",
      accounts: [configVariable("BASE_SEPOLIA_PRIVATE_KEY")],
    },
  },
});
