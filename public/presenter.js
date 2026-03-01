// Presenter functionality
class Presenter {
    constructor() {
        this.socket = null;
        this.roomId = null;
        this.screenStream = null;
        this.peerConnections = new Map(); // studentId -> RTCPeerConnection
        this.students = new Set();
        this.isSharing = false;
        
        this.initializeSocket();
    }

    initializeSocket() {
        this.socket = io();
        
        this.socket.on('room-created', (roomId) => {
            this.roomId = roomId;
            document.getElementById('currentRoomId').textContent = roomId;
            document.getElementById('roomInfo').style.display = 'block';
            
            // Generate and display shareable link
            const shareableLink = app.generateShareableLink(roomId);
            webrtcUtils.addLogMessage('logMessages', `Room created: ${roomId}`, 'success');
            webrtcUtils.addLogMessage('logMessages', `Shareable link: ${shareableLink}`, 'info');
            
            // Also show the link in a more prominent way
            const roomInfoDiv = document.getElementById('roomInfo');
            const linkElement = document.createElement('div');
            linkElement.style.marginTop = '10px';
            linkElement.style.padding = '10px';
            linkElement.style.backgroundColor = '#e3f2fd';
            linkElement.style.borderRadius = '5px';
            linkElement.innerHTML = `
                <p><strong>Student Link:</strong></p>
                <div style="display: flex; gap: 5px; margin-bottom: 5px;">
                    <input type="text" value="${shareableLink}" readonly style="flex: 1; padding: 5px; font-family: monospace;" 
                           id="shareableLinkInput" onclick="this.select()" title="Click to copy">
                    <button class="btn btn-small" onclick="copyShareableLink('${shareableLink}')" style="padding: 5px 10px;">
                        📋 Copy
                    </button>
                </div>
                <p style="font-size: 0.9em; color: #666; margin-top: 5px;">
                    Share this link with students or display it on screen
                </p>
            `;
            roomInfoDiv.appendChild(linkElement);
        });

        this.socket.on('student-joined', (studentId) => {
            this.students.add(studentId);
            this.updateStudentCount();
            webrtcUtils.addLogMessage('logMessages', `Student joined: ${studentId}`, 'success');
            
            // Start WebRTC connection with new student
            this.connectToStudent(studentId);
        });

        this.socket.on('student-disconnected', (studentId) => {
            this.students.delete(studentId);
            this.updateStudentCount();
            this.updateParticipantsList();
            webrtcUtils.addLogMessage('logMessages', `Student left: ${studentId}`, 'warning');
            
            // Clean up peer connection
            this.disconnectFromStudent(studentId);
        });

        this.socket.on('participants-updated', (participants) => {
            console.log('Participants updated:', participants);
            this.updateParticipantsList(participants);
        });

        this.socket.on('offer', async (data) => {
            await this.handleOffer(data);
        });

        this.socket.on('answer', async (data) => {
            await this.handleAnswer(data);
        });

        this.socket.on('ice-candidate', async (data) => {
            await this.handleIceCandidate(data);
        });
    }

    updateStudentCount() {
        document.getElementById('studentCount').textContent = this.students.size;
    }

    updateParticipantsList(participants = null) {
        const participantsList = document.getElementById('participantsList');
        
        if (!participants) {
            // Get current participants from server if not provided
            this.socket.emit('get-participants', this.roomId);
            return;
        }
        
        if (participants.length === 0) {
            participantsList.innerHTML = '<p class="no-participants">No participants yet</p>';
            return;
        }
        
        participantsList.innerHTML = participants.map(participant => {
            const initials = participant.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
            const joinedTime = new Date(participant.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            
            return `
                <div class="participant-item">
                    <div class="participant-avatar">${initials}</div>
                    <div class="participant-info">
                        <div class="participant-name">${participant.name}</div>
                        <div class="participant-email">${participant.email}</div>
                    </div>
                    <div class="participant-time">${joinedTime}</div>
                </div>
            `;
        }).join('');
    }

    async connectToStudent(studentId) {
        try {
            const peerConnection = webrtcUtils.createPeerConnection();
            
            // Add screen track if already sharing
            if (this.screenStream) {
                console.log('Adding tracks to connection for student:', studentId);
                this.screenStream.getTracks().forEach(track => {
                    console.log('Adding track:', track.kind, track.label);
                    peerConnection.addTrack(track, this.screenStream);
                });
            }
            
            // Setup ICE handlers
            webrtcUtils.setupIceHandlers(peerConnection, this.socket, studentId);
            
            // Store connection
            this.peerConnections.set(studentId, peerConnection);
            
            // Create and send offer
            const success = await webrtcUtils.createOffer(
                peerConnection, 
                this.socket, 
                studentId, 
                this.roomId
            );
            
            if (success) {
                webrtcUtils.addLogMessage('logMessages', `Connecting to student: ${studentId}`, 'info');
            }
            
        } catch (error) {
            console.error('Error connecting to student:', error);
            webrtcUtils.addLogMessage('logMessages', `Failed to connect to ${studentId}: ${error.message}`, 'error');
        }
    }

    disconnectFromStudent(studentId) {
        const peerConnection = this.peerConnections.get(studentId);
        if (peerConnection) {
            peerConnection.close();
            this.peerConnections.delete(studentId);
        }
    }

    async handleOffer(data) {
        const { sender, offer } = data;
        let peerConnection = this.peerConnections.get(sender);
        
        if (!peerConnection) {
            peerConnection = webrtcUtils.createPeerConnection();
            
            // Add screen track if sharing
            if (this.screenStream) {
                this.screenStream.getTracks().forEach(track => {
                    peerConnection.addTrack(track, this.screenStream);
                });
            }
            
            // Setup ICE handlers
            webrtcUtils.setupIceHandlers(peerConnection, this.socket, sender);
            
            this.peerConnections.set(sender, peerConnection);
        }
        
        const success = await webrtcUtils.handleOffer(
            peerConnection,
            this.socket,
            offer,
            sender,
            this.roomId
        );
        
        if (success) {
            webrtcUtils.addLogMessage('logMessages', `Handled offer from: ${sender}`, 'info');
        }
    }

    async handleAnswer(data) {
        const { sender, answer } = data;
        const peerConnection = this.peerConnections.get(sender);
        
        if (peerConnection) {
            const success = await webrtcUtils.handleAnswer(peerConnection, answer);
            if (success) {
                webrtcUtils.addLogMessage('logMessages', `Connection established with: ${sender}`, 'success');
                webrtcUtils.updateConnectionStatus('connectionStatus', 'connected', `Connected to ${this.students.size} student(s)`);
            }
        }
    }

    async handleIceCandidate(data) {
        const { sender, candidate } = data;
        const peerConnection = this.peerConnections.get(sender);
        
        if (peerConnection) {
            await webrtcUtils.handleIceCandidate(peerConnection, candidate);
        }
    }

    async startScreenShare() {
        try {
            if (!webrtcUtils.checkBrowserSupport()) {
                return;
            }
            
            // Get screen capture with automatic quality regulation
            this.screenStream = await webrtcUtils.getScreenCapture('auto');
            console.log('Screen stream obtained:', this.screenStream);
            console.log('Stream tracks:', this.screenStream.getTracks());
            
            // Show preview
            const previewVideo = document.getElementById('previewVideo');
            previewVideo.srcObject = this.screenStream;
            document.getElementById('previewContainer').style.display = 'block';
            
            // Update UI
            document.getElementById('startShareBtn').style.display = 'none';
            document.getElementById('stopShareBtn').style.display = 'inline-flex';
            
            // Register stream with SFU instead of individual connections
            if (this.roomId) {
                this.registerStreamWithSFU();
                
                // Add tracks to existing peer connections
                this.peerConnections.forEach((peerConnection, studentId) => {
                    console.log('Adding tracks to existing connection for student:', studentId);
                    this.screenStream.getTracks().forEach(track => {
                        console.log('Adding track:', track.kind, track.label);
                        peerConnection.addTrack(track, this.screenStream);
                    });
                    
                    // Create new offer with video track
                    webrtcUtils.createOffer(peerConnection, this.socket, studentId, this.roomId);
                });
            }
            
            this.isSharing = true;
            webrtcUtils.addLogMessage('logMessages', 'Screen sharing started with SFU', 'success');
            webrtcUtils.updateConnectionStatus('connectionStatus', 'connected', 'Sharing screen');
            
            // Handle stream end
            this.screenStream.getVideoTracks()[0].onended = () => {
                this.stopScreenShare();
            };
            
        } catch (error) {
            console.error('Error starting screen share:', error);
            webrtcUtils.addLogMessage('logMessages', `Failed to start screen share: ${error.message}`, 'error');
        }
    }

    // Register stream with SFU for scalable distribution
    registerStreamWithSFU() {
        if (!this.screenStream || !this.roomId) return;
        
        // Create stream metadata object (don't modify MediaStream directly)
        const streamMetadata = {
            id: `stream_${this.roomId}_${Date.now()}`,
            roomId: this.roomId,
            quality: this.screenStream.quality || 'auto',
            stream: this.screenStream // Reference to actual MediaStream
        };
        
        // Notify server about new stream
        this.socket.emit('stream-register', {
            roomId: this.roomId,
            streamId: streamMetadata.id,
            quality: streamMetadata.quality
        });
        
        // Store metadata for later use
        this.streamMetadata = streamMetadata;
        
        webrtcUtils.addLogMessage('logMessages', 'Stream registered with SFU', 'info');
    }

    stopScreenShare() {
        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => track.stop());
            this.screenStream = null;
        }
        
        // Remove video tracks from all peer connections
        this.peerConnections.forEach((peerConnection) => {
            const senders = peerConnection.getSenders();
            senders.forEach(sender => {
                if (sender.track && sender.track.kind === 'video') {
                    peerConnection.removeTrack(sender);
                }
            });
        });
        
        // Update UI
        document.getElementById('previewContainer').style.display = 'none';
        document.getElementById('startShareBtn').style.display = 'inline-flex';
        document.getElementById('stopShareBtn').style.display = 'none';
        
        this.isSharing = false;
        webrtcUtils.addLogMessage('logMessages', 'Screen sharing stopped', 'warning');
        webrtcUtils.updateConnectionStatus('connectionStatus', 'disconnected', 'Not sharing');
        
        // Notify students
        if (this.roomId) {
            this.socket.emit('screen-stopped', this.roomId);
        }
    }

    stopSharing() {
        this.stopScreenShare();
        
        // Close all peer connections
        this.peerConnections.forEach((peerConnection, studentId) => {
            peerConnection.close();
        });
        this.peerConnections.clear();
        this.students.clear();
        
        // Reset UI
        document.getElementById('roomInfo').style.display = 'none';
        document.getElementById('roomIdInput').value = '';
        this.roomId = null;
        
        webrtcUtils.addLogMessage('logMessages', 'Presentation ended', 'info');
    }
}

// Global presenter instance
let presenter = null;
