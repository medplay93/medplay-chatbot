const imapSimple = require('imap-simple');

const config = {
    imap: {
        user: 'medplay93@gmail.com',
        password: 'hzcw zpqn wxdi pyft',
        host: 'imap.gmail.com',
        port: 993,
        tls: true,
        tlsOptions: { rejectUnauthorized: false },
        authTimeout: 10000
    }
};

// Renombramos la función para que index.js la reconozca al llamarla
async function obtenerCodDisney() {
    let connection;
    try {
        console.time("Tiempo de ejecución");
        
        connection = await imapSimple.connect(config);
        await connection.openBox('[Gmail]/Papelera');
        
        const todosLosMensajes = await connection.search(['ALL'], { 
            bodies: ['HEADER'], 
            markSeen: false 
        });
        
        if (todosLosMensajes.length === 0) {
            console.log("La papelera está totalmente vacía en el servidor.");
            connection.end();
            console.timeEnd("Tiempo de ejecución");
            return null;
        }

        const correosDisney = todosLosMensajes.filter(msg => {
            const part = msg.parts.find(p => p.which === 'HEADER');
            const asunto = (part && part.body && part.body.subject) ? part.body.subject[0].toLowerCase() : "";
            return asunto.includes('disney');
        });

        if (correosDisney.length === 0) {
            console.log("Se encontraron correos, pero ninguno tiene la palabra 'Disney' en el asunto.");
            connection.end();
            console.timeEnd("Tiempo de ejecución");
            return null;
        }

        const ultimoUid = correosDisney[correosDisney.length - 1].attributes.uid;
        console.log(`Correo de Disney detectado de forma segura (UID: ${ultimoUid}). Descargando contenido...`);

        const correoFinal = await connection.search([['UID', ultimoUid]], { 
            bodies: [''], 
            markSeen: false 
        });
        
        let cuerpoCompleto = "";
        correoFinal[0].parts.forEach(part => {
            if (part.body) cuerpoCompleto += part.body;
        });

        let textoLimpio = cuerpoCompleto.replace(/<[^>]+>/g, ' ');
        textoLimpio = textoLimpio.replace(/=\r\n/g, '').replace(/=3D/g, '=').replace(/=20/g, ' ');

        const todosLosNumeros = textoLimpio.match(/\b\d{6}\b/g);

        if (todosLosNumeros) {
            const numerosValidos = todosLosNumeros.filter(n => n !== '000000');
            
            if (numerosValidos.length > 0) {
                const codigoFinal = numerosValidos[numerosValidos.length - 1];
                console.log("\nCÓDIGO EXTRAÍDO CON ÉXITO:", codigoFinal);
                
                // Corregido: Cerramos la conexión IMAP ANTES de hacer el return
                connection.end();
                console.timeEnd("Tiempo de ejecución");
                return codigoFinal;
            } else {
                console.log("Solo se encontraron números de sistema (000000).");
            }
        } else {
            console.log("No se encontró ningún número de 6 dígitos.");
        }

        connection.end();
        console.timeEnd("Tiempo de ejecución");
        return null;
        
    } catch (err) {
        console.error("Error crítico en obtenerCodDisney:", err);
        if (connection) {
            try { connection.end(); } catch (e) {}
        }
        return null;
    }
}

// EXPORTACIÓN EXPLICITA: Esto permite que index.js la use como una función normal
module.exports = obtenerCodDisney;