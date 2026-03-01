// Student functionality
class Student {
    constructor() {
        this.socket = null;
        this.roomId = null;
        this.presenterId = null;
        this.peerConnection = null;
        this.isConnected = false;
        this.currentQuality = 'auto';
        this.studentInfo = null; // Store student registration info
        
        this.initializeSocket();
    }

    initializeSocket() {
        this.socket = io();
        
        this.socket.on('room-joined', (roomId) => {
            this.roomId = roomId;
            document.getElementById('joinedRoomId').textContent = roomId;
            document.getElementById('joinedRoomInfo').style.display = 'block';
            document.getElementById('joinRoomId').value = '';
            webrtcUtils.addLogMessage('logMessages', `Joined room: ${roomId}`, 'success');
            
            // Check if presenter is already in the room and connect
            setTimeout(() => {
                this.connectToPresenter();
            }, 1000);
            
            // Also try to connect again if presenter info comes later
            setTimeout(() => {
                if (!this.isConnected && this.presenterId) {
                    console.log('Retrying connection to presenter...');
                    this.connectToPresenter();
                }
            }, 3000);
        });

        this.socket.on('room-error', (error) => {
            alert(error);
            webrtcUtils.addLogMessage('logMessages', `Error: ${error}`, 'error');
        });

        this.socket.on('presenter-info', (data) => {
            this.presenterId = data.presenterId;
            console.log('Received presenter ID:', this.presenterId);
            webrtcUtils.addLogMessage('logMessages', 'Presenter info received', 'info');
        });

        this.socket.on('presenter-joined', () => {
            webrtcUtils.addLogMessage('logMessages', 'Presenter is ready', 'info');
            this.connectToPresenter();
        });

        this.socket.on('presenter-disconnected', () => {
            this.disconnect();
            alert('Presenter has left the presentation');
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

        this.socket.on('presenter-joined', () => {
            webrtcUtils.addLogMessage('logMessages', 'Presenter is ready', 'info');
            this.connectToPresenter();
        });
    }

    // Connect to SFU stream instead of direct P2P
    async connectToSFUStream(streamId, roomId) {
        try {
            console.log(`Connecting to SFU stream: ${streamId}`);
            
            // Request stream from SFU
            this.socket.emit('stream-subscribe', {
                streamId: streamId,
                roomId: roomId,
                quality: this.currentQuality
            });
            
            webrtcUtils.addLogMessage('logMessages', 'Subscribed to stream', 'success');
            
        } catch (error) {
            console.error('Error connecting to SFU stream:', error);
            webrtcUtils.addLogMessage('logMessages', `Failed to subscribe: ${error.message}`, 'error');
        }
    }

    async connectToPresenter() {
        try {
            if (!webrtcUtils.checkBrowserSupport()) {
                return;
            }
            
            if (!this.presenterId) {
                console.log('Presenter ID not yet received, waiting...');
                webrtcUtils.addLogMessage('logMessages', 'Waiting for presenter information...', 'warning');
                return;
            }
            
            console.log('Connecting to presenter:', this.presenterId);
            webrtcUtils.addLogMessage('logMessages', 'Connecting to presenter...', 'info');
            
            this.peerConnection = webrtcUtils.createPeerConnection();
            
            // Setup ICE handlers
            this.peerConnection.onicecandidate = (event) => {
                if (event.candidate) {
                    this.socket.emit('ice-candidate', {
                        target: this.presenterId,
                        candidate: event.candidate
                    });
                }
            };
            
            // Handle incoming tracks
            this.peerConnection.ontrack = (event) => {
                console.log('ontrack event received:', event);
                console.log('Tracks:', event.tracks);
                console.log('Streams:', event.streams);
                
                if (event.streams && event.streams.length > 0) {
                    const [remoteStream] = event.streams;
                    const videoElement = document.getElementById('screenVideo');
                    
                    console.log('Setting video srcObject to:', remoteStream);
                    videoElement.srcObject = remoteStream;
                    videoElement.style.display = 'block';
                    document.getElementById('waitingMessage').style.display = 'none';
                    
                    webrtcUtils.addLogMessage('logMessages', 'Receiving screen share', 'success');
                    document.getElementById('connectionStatusText').textContent = 'Connected';
                } else {
                    console.warn('No streams received in ontrack event');
                    webrtcUtils.addLogMessage('logMessages', 'No video stream received', 'warning');
                }
            };
            
            // Monitor connection state
            this.peerConnection.oniceconnectionstatechange = () => {
                const state = this.peerConnection.iceConnectionState;
                console.log('ICE connection state:', state);
                
                let statusText = 'Connecting...';
                switch(state) {
                    case 'connected':
                    case 'completed':
                        statusText = 'Connected';
                        this.isConnected = true;
                        break;
                    case 'connecting':
                        statusText = 'Connecting...';
                        break;
                    case 'disconnected':
                        statusText = 'Disconnected';
                        this.isConnected = false;
                        break;
                    case 'failed':
                        statusText = 'Connection Failed';
                        this.isConnected = false;
                        break;
                    case 'closed':
                        statusText = 'Connection Closed';
                        this.isConnected = false;
                        break;
                }
                
                document.getElementById('connectionStatusText').textContent = statusText;
            };
            
            // Create offer to initiate connection
            const offer = await this.peerConnection.createOffer({
                offerToReceiveAudio: false,
                offerToReceiveVideo: true
            });
            
            await this.peerConnection.setLocalDescription(offer);
            
            this.socket.emit('offer', {
                target: this.presenterId, // Use actual presenter socket ID
                roomId: this.roomId,
                offer: offer
            });
            
            webrtcUtils.addLogMessage('logMessages', 'Connecting to presenter...', 'info');
            
        } catch (error) {
            console.error('Error connecting to presenter:', error);
            webrtcUtils.addLogMessage('logMessages', `Connection failed: ${error.message}`, 'error');
        }
    }

    async handleOffer(data) {
        const { sender, offer } = data;
        
        if (!this.peerConnection) {
            this.peerConnection = webrtcUtils.createPeerConnection();
            
            // Setup ICE handlers
            this.peerConnection.onicecandidate = (event) => {
                if (event.candidate) {
                    this.socket.emit('ice-candidate', {
                        target: sender,
                        candidate: event.candidate
                    });
                }
            };
            
            // Handle incoming tracks
            this.peerConnection.ontrack = (event) => {
                const [remoteStream] = event.streams;
                const videoElement = document.getElementById('screenVideo');
                videoElement.srcObject = remoteStream;
                videoElement.style.display = 'block';
                document.getElementById('waitingMessage').style.display = 'none';
                
                webrtcUtils.addLogMessage('logMessages', 'Receiving screen share', 'success');
                document.getElementById('connectionStatusText').textContent = 'Connected';
            };
            
            // Monitor connection state
            this.peerConnection.oniceconnectionstatechange = () => {
                const state = this.peerConnection.iceConnectionState;
                let statusText = 'Connecting...';
                
                switch(state) {
                    case 'connected':
                    case 'completed':
                        statusText = 'Connected';
                        this.isConnected = true;
                        break;
                    case 'connecting':
                        statusText = 'Connecting...';
                        break;
                    case 'disconnected':
                        statusText = 'Disconnected';
                        this.isConnected = false;
                        break;
                    case 'failed':
                        statusText = 'Connection Failed';
                        this.isConnected = false;
                        break;
                    case 'closed':
                        statusText = 'Connection Closed';
                        this.isConnected = false;
                        break;
                }
                
                document.getElementById('connectionStatusText').textContent = statusText;
            };
        }
        
        const success = await webrtcUtils.handleOffer(
            this.peerConnection,
            this.socket,
            offer,
            sender,
            this.roomId
        );
        
        if (success) {
            webrtcUtils.addLogMessage('logMessages', 'Connection established', 'success');
        }
    }

    async handleAnswer(data) {
        const { answer } = data;
        
        if (this.peerConnection) {
            const success = await webrtcUtils.handleAnswer(this.peerConnection, answer);
            if (success) {
                webrtcUtils.addLogMessage('logMessages', 'Connection confirmed', 'success');
            }
        }
    }

    async handleIceCandidate(data) {
        const { candidate } = data;
        
        if (this.peerConnection) {
            await webrtcUtils.handleIceCandidate(this.peerConnection, candidate);
        }
    }

    stopReceiving() {
        const videoElement = document.getElementById('screenVideo');
        videoElement.srcObject = null;
        videoElement.style.display = 'none';
        document.getElementById('waitingMessage').style.display = 'flex';
        document.getElementById('connectionStatusText').textContent = 'Waiting for presenter...';
    }

    disconnect() {
        if (this.peerConnection) {
            this.peerConnection.close();
            this.peerConnection = null;
        }
        
        this.stopReceiving();
        this.isConnected = false;
        
        // Reset UI
        document.getElementById('joinedRoomInfo').style.display = 'none';
        this.roomId = null;
        
        webrtcUtils.addLogMessage('logMessages', 'Disconnected from presentation', 'warning');
    }

    toggleQuality() {
        const qualities = ['auto', 'low', 'medium', 'high'];
        const currentIndex = qualities.indexOf(this.currentQuality);
        const nextIndex = (currentIndex + 1) % qualities.length;
        this.currentQuality = qualities[nextIndex];
        
        document.getElementById('qualityText').textContent = 
            this.currentQuality.charAt(0).toUpperCase() + this.currentQuality.slice(1);
        
        // Apply quality settings if connected
        if (this.peerConnection && this.isConnected) {
            const receiver = this.peerConnection.getReceivers().find(r => 
                r.track && r.track.kind === 'video'
            );
            
            if (receiver) {
                let constraints = {};
                switch(this.currentQuality) {
                    case 'low':
                        constraints = {
                            width: { max: 640 },
                            height: { max: 480 },
                            frameRate: { max: 15 }
                        };
                        break;
                    case 'medium':
                        constraints = {
                            width: { max: 1280 },
                            height: { max: 720 },
                            frameRate: { max: 25 }
                        };
                        break;
                    case 'high':
                        constraints = {
                            width: { max: 1920 },
                            height: { max: 1080 },
                            frameRate: { max: 30 }
                        };
                        break;
                    default:
                        constraints = {}; // Auto
                }
                
                receiver.setParameters(constraints).catch(e => {
                    console.warn('Failed to set receiver parameters:', e);
                });
            }
        }
        
        webrtcUtils.addLogMessage('logMessages', `Quality set to: ${this.currentQuality}`, 'info');
    }

    toggleFullscreen() {
        const videoElement = document.getElementById('screenVideo');
        const container = document.getElementById('screenContainer');
        
        if (!document.fullscreenElement) {
            // Request fullscreen for the container, not just video
            if (container.requestFullscreen) {
                container.requestFullscreen().catch(err => {
                    console.error('Error attempting to enable fullscreen:', err);
                    webrtcUtils.addLogMessage('logMessages', 'Failed to enter fullscreen', 'error');
                });
            } else if (container.webkitRequestFullscreen) {
                container.webkitRequestFullscreen();
            } else if (container.msRequestFullscreen) {
                container.msRequestFullscreen();
            }
            
            // Make video fill the container when fullscreen
            videoElement.style.width = '100%';
            videoElement.style.height = '100%';
            videoElement.style.objectFit = 'contain';
        } else {
            document.exitFullscreen();
        }
    }
}

// Global student instance
let student = null;
