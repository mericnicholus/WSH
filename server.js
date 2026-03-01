const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const path = require('path');

// Import SFU for scalable streaming
const SFUServer = require('./public/sfu-server.js');
const sfu = new SFUServer();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Set IO instance for SFU
sfu.setIO(io);

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();
const participants = new Map(); // roomId -> Map of participantId -> participantInfo

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('create-room', (roomId) => {
    socket.join(roomId);
    
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        presenter: socket.id,
        students: new Set(),
        createdAt: new Date()
      });
    } else {
      rooms.get(roomId).presenter = socket.id;
    }
    
    console.log(`Presenter joined room: ${roomId}`);
    socket.emit('room-created', roomId);
    
    // Notify students that presenter is ready
    socket.to(roomId).emit('presenter-joined');
  });

  socket.on('join-room', (data) => {
    const roomId = typeof data === 'string' ? data : data.roomId;
    const studentInfo = data.studentInfo || null;
    
    socket.join(roomId);
    
    if (rooms.has(roomId)) {
      rooms.get(roomId).students.add(socket.id);
      
      // Store participant information
      if (!participants.has(roomId)) {
        participants.set(roomId, new Map());
      }
      
      // Check for duplicate email
      const roomParticipants = participants.get(roomId);
      let isDuplicate = false;
      
      if (studentInfo) {
        for (const [existingId, existingParticipant] of roomParticipants) {
          if (existingParticipant.email === studentInfo.email) {
            isDuplicate = true;
            break;
          }
        }
        
        if (isDuplicate) {
          socket.emit('room-error', 'This email is already registered in this room');
          return;
        }
        
        participants.get(roomId).set(socket.id, {
          ...studentInfo,
          socketId: socket.id,
          joinedAt: new Date().toISOString(),
          role: 'student'
        });
        console.log(`Student ${studentInfo.name} (${studentInfo.email}) joined room: ${roomId}`);
      } else {
        participants.get(roomId).set(socket.id, {
          name: 'Anonymous Student',
          email: 'unknown@std.must.ac.ug',
          socketId: socket.id,
          joinedAt: new Date().toISOString(),
          role: 'student'
        });
        console.log(`Anonymous student ${socket.id} joined room: ${roomId}`);
      }
      
      // Notify presenter about new student
      const presenterId = rooms.get(roomId).presenter;
      if (presenterId) {
        io.to(presenterId).emit('student-joined', socket.id);
        
        // Send updated participants list to presenter
        const roomParticipants = participants.get(roomId);
        const participantsList = Array.from(roomParticipants.values());
        io.to(presenterId).emit('participants-updated', participantsList);
        
        // Send presenter ID to student for WebRTC connection
        socket.emit('presenter-info', { presenterId });
      }
      
      socket.emit('room-joined', roomId);
    } else {
      socket.emit('room-error', 'Room does not exist');
    }
  });

  // WebRTC signaling
  socket.on('offer', (data) => {
    const { target, roomId, offer } = data;
    console.log(`Offer from ${socket.id} to ${target} in room ${roomId}`);
    
    // Find the target socket and send offer
    const targetSocket = io.sockets.sockets.get(target);
    if (targetSocket) {
      targetSocket.emit('offer', {
        sender: socket.id,
        roomId,
        offer
      });
    } else {
      console.log(`Target ${target} not found for offer`);
    }
  });

  socket.on('answer', (data) => {
    const { target, roomId, answer } = data;
    console.log(`Answer from ${socket.id} to ${target} in room ${roomId}`);
    
    // Find the target socket and send answer
    const targetSocket = io.sockets.sockets.get(target);
    if (targetSocket) {
      targetSocket.emit('answer', {
        sender: socket.id,
        roomId,
        answer
      });
    } else {
      console.log(`Target ${target} not found for answer`);
    }
  });

  socket.on('ice-candidate', (data) => {
    const { target, candidate } = data;
    console.log(`ICE candidate from ${socket.id} to ${target}`);
    
    // Find the target socket and send ICE candidate
    const targetSocket = io.sockets.sockets.get(target);
    if (targetSocket) {
      targetSocket.emit('ice-candidate', {
        sender: socket.id,
        candidate
      });
    } else {
      console.log(`Target ${target} not found for ICE candidate`);
    }
  });

  socket.on('screen-stopped', (roomId) => {
    socket.to(roomId).emit('screen-stopped');
  });

  // SFU stream registration and subscription
  socket.on('stream-register', (data) => {
    const { roomId, streamId, quality } = data;
    console.log(`SFU: Stream ${streamId} registered for room ${roomId} with quality ${quality}`);
    
    // Add stream to SFU
    sfu.addStream(roomId, {
        id: streamId,
        roomId: roomId,
        quality: quality,
        presenterId: socket.id
    });
    
    // Notify existing subscribers
    socket.emit('stream-registered', { streamId, roomId });
  });

  socket.on('stream-subscribe', (data) => {
    const { streamId, roomId, quality } = data;
    console.log(`SFU: Student ${socket.id} subscribing to stream ${streamId} in room ${roomId}`);
    
    // Add subscriber to SFU
    sfu.addSubscriber(roomId, socket.id);
    
    // Send stream to subscriber
    sfu.sendStreamToSubscriber(socket.id, {
        id: streamId,
        roomId: roomId,
        quality: quality
    });
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    
    // Clean up rooms
    rooms.forEach((room, roomId) => {
      if (room.presenter === socket.id) {
        // Presenter disconnected, notify all students
        socket.to(roomId).emit('presenter-disconnected');
        rooms.delete(roomId);
        participants.delete(roomId);
        console.log(`Room ${roomId} closed - presenter disconnected`);
      } else if (room.students.has(socket.id)) {
        // Student disconnected
        room.students.delete(socket.id);
        
        // Remove from participants list
        const roomParticipants = participants.get(roomId);
        if (roomParticipants) {
          roomParticipants.delete(socket.id);
          
          // Notify presenter with updated participants list
          const presenterId = room.presenter;
          if (presenterId) {
            const participantsList = Array.from(roomParticipants.values());
            io.to(presenterId).emit('participants-updated', participantsList);
          }
        }
        
        // Notify presenter
        if (room.presenter) {
          io.to(room.presenter).emit('student-disconnected', socket.id);
        }
      }
    });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log('WebRTC Screen Mirroring System Ready');
});
