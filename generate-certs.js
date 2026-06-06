const selfsigned = require('selfsigned');
const fs = require('fs');
const path = require('path');
const os = require('os');

function generateCerts() {
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' }
  ];

  // Dynamically find all local IPv4 addresses of the host and add them to altNames
  const interfaces = os.networkInterfaces();
  for (const interfaceName in interfaces) {
    for (const iface of interfaces[interfaceName]) {
      if (iface.family === 'IPv4') {
        altNames.push({ type: 7, ip: iface.address });
      }
    }
  }

  // Also pre-add common gateway IPs just in case
  const commonGateways = ['192.168.43.1', '192.168.1.1', '192.168.0.1', '10.0.0.1', '172.16.0.1'];
  for (const gw of commonGateways) {
    if (!altNames.some(name => name.ip === gw)) {
      altNames.push({ type: 7, ip: gw });
    }
  }

  const attrs = [{ name: 'commonName', value: 'BikerMeshNetwork' }];
  const opts = {
    keySize: 2048,
    days: 365,
    algorithm: 'sha256',
    extensions: [{
      name: 'subjectAltName',
      altNames: altNames
    }]
  };

  console.log('Generating self-signed SSL/TLS certificate for HTTPS...');
  console.log('Subject Alternative Names configured:', altNames.map(n => n.ip || n.value).join(', '));
  
  const pems = selfsigned.generate(attrs, opts);

  const certDir = path.join(__dirname, 'certs');
  if (!fs.existsSync(certDir)) {
    fs.mkdirSync(certDir);
  }

  fs.writeFileSync(path.join(certDir, 'key.pem'), pems.private);
  fs.writeFileSync(path.join(certDir, 'cert.pem'), pems.cert);
  console.log('Certificates successfully created in ./certs/');
}

if (require.main === module) {
  generateCerts();
}

module.exports = generateCerts;
