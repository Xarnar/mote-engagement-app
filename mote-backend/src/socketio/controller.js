const { joinRoom } = require('./room.event.controller');
const { sendPoll, closePoll, savePollResponses } = require('./poll.event.controller');
const { sendFlashQuestion, closeFlashQuestion } = require('./flashquestion.event.controller');
const { saveActivity } = require('./record-activity.event.controller');
const { registerSessionLifecycleEvents } = require('./session-lifecycle.event.controller');

const socketController = async (io) => {
  io.on('connection', (client) => {
    try {
      // Controlamos el acceso de los clientes a las salas
      joinRoom(io, client);

      // Manejar eventos relacionados con las encuestas y flashquestions
      sendPoll(io, client);
      sendFlashQuestion(io, client);
      closeFlashQuestion(io, client);
      savePollResponses(io, client);
      closePoll(io, client);

      // Manejo de actividades, guardado
      saveActivity(io, client);

      // Ciclo de vida MoTE-2 (segmentos, quick polls y cierre formal de sesión)
      registerSessionLifecycleEvents(io, client);
      //console.log("Id cliente: ",client.id);
      //console.log("Clientes conectados: ", io.engine.clientsCount);

      client.on('disconnect', () => {
        console.log("Cliente desconectado.", client.id);
        console.log("Clientes conectados: ", io.engine.clientsCount);
        //console.log('Aqui se puede eliminar el usuario de la sala');
      });
    } catch (error) {
      console.error("Error in sockets controller:", error.message);
      // Puedes emitir un mensaje de error al cliente si deseas
      client.emit('error', 'Error server in sockets controller');
      // También puedes desconectar al cliente si es necesario
      client.disconnect();
    }
  });
}

module.exports = { socketController };
