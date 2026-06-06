const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const os = require('os');

// Verify that certificates exist; if not, generate them dynamically
const certsDir = path.join(__dirname, 'certs');
const keyPath = path.join(certsDir, 'key.pem');
const certPath = path.join(certsDir, 'cert.pem');

if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
  console.log('SSL certificates not found! Attempting to generate them...');
  try {
    const generateCerts = require('./generate-certs');
    generateCerts();
  } catch (err) {
    console.error('Failed to automatically generate certificates:', err);
    process.exit(1);
  }
}

// Load SSL certificates
const options = {
  key: fs.readFileSync(keyPath),
  cert: fs.readFileSync(certPath)
};

const app = express();
const PORT = process.env.PORT || 3000;

// Serve frontend static files
app.use(express.static(path.join(__dirname, 'public')));

// Create HTTPS Server
const server = https.createServer(options, app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Active bikers state
// Key: socket.id -> Value: { id, name, bikeModel, location, accuracy, signalStrength, socketId, connectedAt }
const riders = {};

io.on('connection', (socket) => {
  console.log(`[Socket] New raw connection: ${socket.id}`);

  // Handle biker joining the room
  socket.on('join-room', (riderInfo) => {
    const { name, bikeModel } = riderInfo;
    
    // Save rider info
    riders[socket.id] = {
      id: socket.id,
      name: name || 'Biker',
      bikeModel: bikeModel || 'Unknown Bike',
      location: null,
      accuracy: null,
      signalStrength: 'Excellent', // Default signal
      socketId: socket.id,
      connectedAt: Date.now()
    };

    console.log(`[Join] Rider connected: ${riders[socket.id].name} (${riders[socket.id].bikeModel})`);

    // 1. Send the newly joined rider the list of all currently connected riders
    socket.emit('room-roster', Object.values(riders));

    // 2. Broadcast to other riders that a new biker has joined
    socket.broadcast.emit('rider-joined', riders[socket.id]);
  });

  // Handle live GPS updates
  socket.on('update-location', (locData) => {
    const rider = riders[socket.id];
    if (rider) {
      rider.location = {
        lat: locData.lat,
        lng: locData.lng
      };
      rider.accuracy = locData.accuracy;
      
      // Optional: calculate client signal strength indicator based on packet delays or reporting accuracy
      // For now, let's keep it updated with whatever client sends
      if (locData.signalStrength) {
        rider.signalStrength = locData.signalStrength;
      }

      // Broadcast location update to everyone
      io.emit('rider-updated', rider);
    }
  });

  // WebRTC Signaling Relay
  // Forwards SDP Offer, SDP Answer, or ICE Candidates between peers
  socket.on('signal', (data) => {
    const { to, signal } = data;
    if (riders[to]) {
      io.to(to).emit('signal', {
        from: socket.id,
        signal: signal
      });
    }
  });

  // Chat Messaging
  socket.on('chat-message', (msgData) => {
    const rider = riders[socket.id];
    if (!rider) return;

    const chatMsg = {
      id: `${socket.id}-${Date.now()}`,
      from: socket.id,
      fromName: rider.name,
      text: msgData.text,
      timestamp: Date.now()
    };

    if (msgData.recipientId) {
      // Private message
      chatMsg.isPrivate = true;
      chatMsg.recipientId = msgData.recipientId;
      
      // Send to recipient
      io.to(msgData.recipientId).emit('chat-message', chatMsg);
      // Send back to sender
      socket.emit('chat-message', chatMsg);
      console.log(`[Chat] Private message from ${rider.name} to ${msgData.recipientId}: ${msgData.text}`);
    } else {
      // Public group chat
      chatMsg.isPrivate = false;
      io.emit('chat-message', chatMsg);
      console.log(`[Chat] Group message from ${rider.name}: ${msgData.text}`);
    }
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    const rider = riders[socket.id];
    if (rider) {
      console.log(`[Disconnect] Rider left: ${rider.name}`);
      delete riders[socket.id];
      // Notify everyone
      io.emit('rider-left', socket.id);
    }
  });
});

// Boot server and list IPs
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n==================================================');
  console.log(`🚀 BIKER MESH APP RUNNING ON PORT ${PORT}`);
  console.log('==================================================');
  console.log('Bikers on the tour can connect using these URLs:');
  console.log(`- Local: https://localhost:${PORT}`);

  // Get and display local network interface IP addresses
  const interfaces = os.networkInterfaces();
  let ipFound = false;
  for (const name in interfaces) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        console.log(`- Network (${name}): https://${iface.address}:${PORT}`);
        ipFound = true;
      }
    }
  }

  if (!ipFound) {
    console.log('- Mobile Hotspot Host: Check your phone\'s gateway IP (usually https://192.168.43.1:3000 or similar)');
  }
  console.log('--------------------------------------------------');
  console.log('⚠️  Note: Allow the browser to ignore the self-signed SSL certificate warning when prompted.');
  console.log('==================================================\n');
});
