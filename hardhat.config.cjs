// hardhat.config.cjs

module.exports = {
  solidity: {
    version: '0.8.17',
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      viaIR: true,
    },
  },
  paths: {
    sources: 'backend/contracts',
    artifacts: 'backend/artifacts',
    cache: 'backend/artifacts/cache',
  },
  networks: {
    localhost: {
      url: 'http://127.0.0.1:8545',
    },
  },
};