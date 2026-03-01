// Main application controller
class ScreenMirroringApp {
    constructor() {
        this.currentRole = null;
        this.presenter = null;
        this.student = null;
        
        // Initialize app
        this.initializeApp();
    }

    initializeApp() {
        // Check browser compatibility
        if (!webrtcUtils.checkBrowserSupport()) {
            return;
        }
        
        // Add any global event listeners
        document.addEventListener('DOMContentLoaded', () => {
            this.setupEventListeners();
        });
    }

    setupEventListeners() {
        // Handle Enter key in room input fields
        document.getElementById('roomIdInput').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                createRoom();
            }
        });
        
        document.getElementById('joinRoomId').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                joinRoom();
            }
        });
        
        // Handle page visibility change (for mobile optimization)
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                // Page is hidden, potentially reduce quality
                this.optimizeForBackground();
            } else {
                // Page is visible, restore quality
                this.optimizeForForeground();
            }
        });
        
        // Handle network status changes
        window.addEventListener('online', () => {
            webrtcUtils.addLogMessage('logMessages', 'Network connection restored', 'success');
        });
        
        window.addEventListener('offline', () => {
            webrtcUtils.addLogMessage('logMessages', 'Network connection lost', 'error');
        });
        
        // Handle window resize (responsive design)
        window.addEventListener('resize', () => {
            this.handleResize();
        });
    }

    selectRole(role) {
        this.currentRole = role;
        
        // Hide role selector
        document.getElementById('roleSelector').style.display = 'none';
        
        // Show appropriate view
        if (role === 'presenter') {
            document.getElementById('presenterView').style.display = 'grid';
            this.presenter = new Presenter();
            // Add log message only if log container exists
            const logContainer = document.getElementById('logMessages');
            if (logContainer) {
                webrtcUtils.addLogMessage('logMessages', 'Presenter mode activated', 'info');
            }
        } else if (role === 'student') {
            document.getElementById('studentView').style.display = 'grid';
            this.student = new Student();
            // Add log message only if log container exists
            const logContainer = document.getElementById('logMessages');
            if (logContainer) {
                webrtcUtils.addLogMessage('logMessages', 'Student mode activated', 'info');
            }
        }
    }

    optimizeForBackground() {
        // Reduce quality when page is not visible to save bandwidth
        if (this.currentRole === 'student' && this.student && this.student.isConnected) {
            this.student.currentQuality = 'low';
            document.getElementById('qualityText').textContent = 'Low';
            webrtcUtils.addLogMessage('logMessages', 'Optimized for background (low quality)', 'info');
        }
    }

    optimizeForForeground() {
        // Restore quality when page becomes visible
        if (this.currentRole === 'student' && this.student && this.student.isConnected) {
            this.student.currentQuality = 'auto';
            document.getElementById('qualityText').textContent = 'Auto';
            webrtcUtils.addLogMessage('logMessages', 'Restored quality for foreground', 'info');
        }
    }

    handleResize() {
        // Adjust video container size based on viewport
        const videoElement = document.getElementById('screenVideo');
        const container = document.getElementById('screenContainer');
        
        if (videoElement && container) {
            const containerWidth = container.clientWidth;
            const containerHeight = container.clientHeight;
            
            // Maintain aspect ratio
            const aspectRatio = 16 / 9;
            let videoWidth = containerWidth;
            let videoHeight = containerWidth / aspectRatio;
            
            if (videoHeight > containerHeight) {
                videoHeight = containerHeight;
                videoWidth = containerHeight * aspectRatio;
            }
            
            // Apply responsive sizing
            if (window.innerWidth <= 768) {
                // Mobile optimization
                videoElement.style.maxHeight = '50vh';
            } else {
                videoElement.style.maxHeight = '70vh';
            }
        }
    }

    // Utility method to get URL parameters
    getUrlParameter(name) {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get(name);
    }

    // Auto-join room if URL parameter is provided
    autoJoinRoom() {
        const roomId = this.getUrlParameter('room');
        const role = this.getUrlParameter('role');
        
        // Auto-select role if specified in URL
        if (role) {
            if (role === 'student') {
                this.selectRole('student');
            } else if (role === 'presenter') {
                this.selectRole('presenter');
            }
        }
        
        // Auto-join room if room ID is provided and we're in student mode
        if (roomId) {
            if (this.currentRole === 'student') {
                document.getElementById('joinRoomId').value = roomId;
                setTimeout(() => joinRoom(), 500);
            } else if (!this.currentRole && !role) {
                // If no role selected yet, default to student and join
                this.selectRole('student');
                setTimeout(() => {
                    document.getElementById('joinRoomId').value = roomId;
                    joinRoom();
                }, 1000);
            }
        }
    }
    
    // Generate shareable link for students
    generateShareableLink(roomId) {
        const baseUrl = window.location.origin + window.location.pathname;
        return `${baseUrl}?room=${roomId}&role=student`;
    }
}

// Global app instance
let app = null;

// Initialize app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    app = new ScreenMirroringApp();
    // Auto-join room if URL parameters are provided
    app.autoJoinRoom();
});

// Global functions for HTML onclick handlers
function selectRole(role) {
    console.log('selectRole called with:', role);
    console.log('app exists:', !!app);
    
    if (app) {
        try {
            app.selectRole(role);
            console.log('Role selection successful');
        } catch (error) {
            console.error('Error in selectRole:', error);
            alert('Error selecting role: ' + error.message);
        }
    } else {
        console.error('App not initialized');
        alert('Application not initialized. Please refresh the page.');
    }
}

function createRoom() {
    const roomIdInput = document.getElementById('createRoomId');
    let roomId = roomIdInput ? roomIdInput.value.trim() : '';
    
    if (!roomId) {
        roomId = webrtcUtils.generateRoomId();
        if (roomIdInput) {
            roomIdInput.value = roomId;
        }
    }
    
    if (app && app.presenter) {
        app.presenter.socket.emit('create-room', roomId);
    }
}

function joinRoom() {
    const roomId = document.getElementById('joinRoomId').value.trim();
    
    if (!roomId) {
        alert('Please enter a room ID');
        return;
    }
    
    // Check if student registration is required
    if (app && app.student) {
        const name = document.getElementById('studentName').value.trim();
        const email = document.getElementById('studentEmail').value.trim();
        
        // Validation
        if (!name || name.length < 2) {
            alert('Please enter your full name (at least 2 characters)');
            return;
        }
        
        if (!email || !validateStudentEmail(email)) {
            alert('Please enter a valid email address ending with @std.must.ac.ug');
            return;
        }
        
        // Store student info
        app.student.studentInfo = {
            name: name,
            email: email,
            registeredAt: new Date().toISOString()
        };
        
        console.log('Student registered:', app.student.studentInfo);
    }
    
    if (app && app.student) {
        app.student.socket.emit('join-room', {
            roomId: roomId,
            studentInfo: app.student.studentInfo
        });
    }
}

// Validate student email format (must end with @std.must.ac.ug)
function validateStudentEmail(email) {
    const emailRegex = /^[^\s@]+@std\.must\.ac\.ug$/;
    return emailRegex.test(email);
}

function startScreenShare() {
    if (app && app.presenter) {
        app.presenter.startScreenShare();
    }
}

function stopScreenShare() {
    if (app && app.presenter) {
        app.presenter.stopScreenShare();
    }
}

function stopSharing() {
    if (app && app.presenter) {
        app.presenter.stopSharing();
    }
}

function leaveRoom() {
    if (app && app.student) {
        app.student.disconnect();
    }
}

function toggleFullscreen() {
    if (app && app.student) {
        app.student.toggleFullscreen();
    }
}

function toggleQuality() {
    if (app && app.student) {
        app.student.toggleQuality();
    }
}

// Copy shareable link to clipboard
function copyShareableLink(link) {
    copyToClipboard(link);
}

// Handle page unload to clean up connections
window.addEventListener('beforeunload', () => {
    if (app) {
        if (app.presenter) {
            app.presenter.stopSharing();
        }
        if (app.student) {
            app.student.disconnect();
        }
    }
});
