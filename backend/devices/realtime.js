const { Server } = require('socket.io');

function createRealtimeServer(httpServer) {

    const io = new Server(httpServer);

    io.on('connection', socket => {

        // Temporary development tenant
        socket.join('tenant:1');

        console.log('Socket connected:', socket.id);

        socket.emit('connection.ready', {
            status: 'CONNECTED',
            timestamp: new Date().toISOString()
        });

        socket.on('disconnect', () => {
            console.log('Socket disconnected:', socket.id);
        });
    });

    return io;
}

module.exports = { createRealtimeServer };