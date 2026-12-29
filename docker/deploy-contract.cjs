const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');

async function main() {
  const provider = new ethers.JsonRpcProvider(
    process.env.WEB3_PROVIDER || 'http://hardhat:8545'
  );

  const accounts = await provider.send('eth_accounts', []);
  if (!accounts.length) {
    throw new Error('Hardhat returned no unlocked development accounts');
  }

  const signer = await provider.getSigner(accounts[0]);
  const artifactPath = path.resolve(
    __dirname,
    '../backend/artifacts/backend/contracts/ClaimRegistry.sol/ClaimRegistry.json'
  );

  if (!fs.existsSync(artifactPath)) {
    throw new Error(`ClaimRegistry artifact not found: ${artifactPath}`);
  }

  const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
  const factory = new ethers.ContractFactory(
    artifact.abi,
    artifact.bytecode,
    signer
  );

  const contract = await factory.deploy();
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  const policyId = 'LOCAL-DEMO-POLICY';
  const policyTx = await contract.registerPolicy(
    policyId,
    await signer.getAddress(),
    ethers.ZeroHash
  );
  await policyTx.wait();

  const deploymentFile = '/deployment-state/deployments.json';
  fs.mkdirSync(path.dirname(deploymentFile), { recursive: true });
  fs.writeFileSync(
    deploymentFile,
    JSON.stringify(
      {
        ClaimRegistry: address,
        chainId: '31337',
        demoPolicyId: policyId,
        deployedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  console.log(`ClaimRegistry deployed: ${address}`);
  console.log(`Registered test policy: ${policyId}`);
}

main().catch((error) => {
  console.error('Local contract deployment failed:', error);
  process.exitCode = 1;
});
