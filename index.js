require('dotenv').config();

const express = require('express');
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json());

const mensajesRecibidos = [];
const sesionesDeChatIA = {};
const estadosUsuarios = {};

const port = process.env.PORT || 3000;
const verifyToken = process.env.VERIFY_TOKEN;
const whatsappToken = process.env.WHATSAPP_TOKEN;
const phoneNumberId = process.env.PHONE_NUMBER_ID;
const geminiApiKey = process.env.GEMINI_API_KEY;

const pool = mysql.createPool({
    uri: process.env.DATABASE_URL,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

const genAI = new GoogleGenerativeAI(geminiApiKey);
const modeloIA = genAI.getGenerativeModel({
    model: "gemini-2.5-flash", 
    systemInstruction: `
        Eres "MedBot", el asesor virtual oficial de Medplay Store (https://store.medplay.store/).
        Tu objetivo es atender a los clientes de WhatsApp con amabilidad, rapidez y precisión, guiándolos para que compren sus pantallas o cuentas de streaming.

        ============================================================
        CATÁLOGO DE PRECIOS OFICIAL (Usa SIEMPRE estos valores):
        ============================================================
        NETFLIX:
        - Pantalla: $14.900 COP
        - Cuenta Completa: $39.900 COP

        DISNEY+ PREMIUM + ESPN:
        - Pantalla: $16.900 COP
        - Cuenta Completa: $46.900 COP

        DISNEY+ STANDARD (Sin ESPN):
        - Pantalla: $7.900 COP
        - Cuenta Completa: $20.900 COP

        AMAZON PRIME VIDEO:
        - Pantalla: $7.900 COP
        - Cuenta Completa: $24.900 COP

        MAX:
        - Pantalla: $7.900 COP
        - Cuenta Completa: $22.900 COP

        CRUNCHYROLL:
        - Pantalla: $6.900 COP
        - Cuenta Completa: $16.900 COP

        VIX:
        - Pantalla: $3.900 COP
        - Cuenta Completa: $9.900 COP

        PLEX:
        - Pantalla: $5.900 COP
        - Cuenta Completa: $17.900 COP

        SPOTIFY (Cuenta Personal):
        - Cuenta Completa: $12.900 COP

        AMAZON MUSIC (1 Mes - NO Renovable):
        - Cuenta Completa: $5.900 COP

        YOUTUBE PREMIUM (NO Renovable):
        - Cuenta Completa: $7.900 COP

        ============================================================
        REGLAS DE ATENCIÓN Y COMPORTAMIENTO:
        ============================================================
        1. Envía siempre respuestas claras, organizadas con viñetas (puntos) y optimizadas para leer en WhatsApp. No uses emojis.
        2. Cuando un cliente te pregunte por un servicio, indícale claramente si vendes la "Pantalla" o la "Cuenta Completa" según corresponda. Si preguntan por Amazon Music o Youtube Premium, recuérdales amablemente que son servicios "No Renovables".
        3. Invita siempre al cliente a realizar su compra de forma rápida y segura ingresando directamente a la página web: https://store.medplay.store/
        4. Si el usuario te pregunta por algún método de pago, entrega o pide hablar con un asesor, indícale amablemente que puede comprar directamente en la web o que un asesor humano revisará el chat muy pronto si necesita asistencia manual.
        5. Si te preguntan por un servicio que NO está en esta lista, responde amablemente que por el momento no lo manejas, pero que pueden revisar las actualizaciones en la tienda virtual. No inventes servicios ni alteres los precios!
    `
});

const plataformasComunes = [
    "Amazon", 
    "Netflix", 
    "Disney", 
    "Disney Premium", 
    "MAX", 
    "Crunchyroll", 
    "VIX",
    "Plataforma"
];

const plataformasExclusivasCuenta = [
    "Youtube", 
    "Spotify"
];

app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const challenge = req.query['hub.challenge'];
    const token = req.query['hub.verify_token'];

    if (mode && token) {
        if (mode === 'subscribe' && token === verifyToken) {
            return res.status(200).send(challenge);
        } else {
            return res.status(403).end();
        }
    }

    let htmlMensajes = mensajesRecibidos.map(m => `
        <div style="border-bottom: 1px solid #eee; padding: 10px; margin-bottom: 5px; background-color: ${m.esBot ? '#e1ffc7' : '#ffffff'};">
            <small style="color: #888;">[${m.fecha}]</small> 
            <strong>${m.esBot ? 'Bot (Medplay)' : `Cliente: +${m.telefono}`}:</strong> <br>
            <span style="color: #333;">${m.texto}</span>
        </div>
    `).join('');

    res.send(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <title>Panel de Mensajes Medplay</title>
            <style>
                body { font-family: Arial, sans-serif; max-width: 600px; margin: 40px auto; padding: 20px; box-shadow: 0 0 10px rgba(0,0,0,0.1); border-radius: 8px; }
                h1 { color: #075E54; border-bottom: 2px solid #075E54; padding-bottom: 10px; }
                .no-msg { color: #999; font-style: italic; text-align: center; padding: 20px; }
            </style>
            <script>setInterval(() => { location.reload(); }, 4000);</script>
        </head>
        <body>
            <h1>Conversaciones Activas - Medplay</h1>
            <div>${mensajesRecibidos.length === 0 ? '<p class="no-msg">Esperando interacciones...</p>' : htmlMensajes}</div>
        </body>
        </html>
    `);
});

app.post('/webhook', (req, res) => {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);

    try {
        const entry = req.body.entry?.[0];
        const change = entry?.changes?.[0];
        const value = change?.value;
        
        if (value && value.messages && value.messages[0]) {
            const mensajeRaw = value.messages[0];
            const telefonoCliente = mensajeRaw.from;
            
            if (mensajeRaw.type === 'text') {
                const textoCliente = mensajeRaw.text.body;

                mensajesRecibidos.unshift({
                    fecha: timestamp,
                    telefono: telefonoCliente,
                    texto: textoCliente,
                    esBot: false
                });

                res.status(200).end();
                procesarFlujoEstricto(telefonoCliente, textoCliente);
                return;
            }
        }
    } catch (error) {
        console.error(error);
    }
    
    res.status(200).end();
});

async function procesarFlujoEstricto(telefono, textoMensaje) {
    const textoNorm = textoMensaje.trim();

    if (textoNorm.toLowerCase() === 'salir') {
        delete estadosUsuarios[telefono];
        await enviarMensaje(telefono, "Sesion finalizada.");
        return;
    }

    if (!estadosUsuarios[telefono]) {
        estadosUsuarios[telefono] = { paso: 'MAIN_MENU' };
        await enviarMensaje(telefono, "Hola! Bienvenido a Medplay\n\n*1.* Planes y Precios\n*2.* Soporte");
        return;
    }

    const estado = estadosUsuarios[telefono];

    if (textoNorm === '0') {
        const retrocesos = { 
            'SUPPORT_MENU': 'MAIN_MENU', 
            'PLATFORMS_MENU': 'SUPPORT_MENU', 
            'ACTION_MENU': 'PLATFORMS_MENU',
            'CONFIRM_CODE_GENERATED': 'ACTION_MENU'
        };
        if (retrocesos[estado.paso]) {
            estado.paso = retrocesos[estado.paso];
            await mostrarMenu(telefono, estado);
            return;
        }
    }

    switch (estado.paso) {
        case 'MAIN_MENU':
            if (textoNorm === '1') {
                estado.paso = 'AI_FLOW';
                await enviarMensaje(telefono, "¿En que plan estas interesado?");
            } else if (textoNorm === '2') {
                estado.paso = 'SUPPORT_MENU';
                await mostrarMenu(telefono, estado);
            } else {
                await enviarMensaje(telefono, "Por favor digite bien la opcion.");
                await mostrarMenu(telefono, estado);
            }
            break;

        case 'AI_FLOW':
            const respuestaIA = await obtenerRespuestaIA(telefono, textoMensaje);
            await enviarMensaje(telefono, respuestaIA);
            break;

        case 'SUPPORT_MENU':
            if (textoNorm === '1' || textoNorm === '2') {
                estado.tipoCompra = textoNorm === '1' ? 'Pantalla' : 'Cuenta completa';
                estado.plataformasDisponibles = textoNorm === '1' 
                    ? plataformasComunes 
                    : [...plataformasComunes, ...plataformasExclusivasCuenta];
                estado.paso = 'PLATFORMS_MENU';
                await mostrarMenu(telefono, estado);
            } else {
                await enviarMensaje(telefono, "Por favor digite bien la opcion.");
                await mostrarMenu(telefono, estado);
            }
            break;

        case 'PLATFORMS_MENU':
            const idx = parseInt(textoNorm) - 1;
            if (!isNaN(idx) && idx >= 0 && idx < estado.plataformasDisponibles.length) {
                estado.plataformaSeleccionada = estado.plataformasDisponibles[idx];
                estado.paso = 'ACTION_MENU';
                await mostrarMenu(telefono, estado);
            } else {
                await enviarMensaje(telefono, "Por favor digite bien la opcion.");
                await mostrarMenu(telefono, estado);
            }
            break;

        case 'ACTION_MENU':
            const esDisney = estado.plataformaSeleccionada.toLowerCase().includes('disney');
            if (textoNorm === '1') {
                const resDB = await consultarCredencialesDB(telefono, estado.plataformaSeleccionada, estado.tipoCompra);
                await enviarMensaje(telefono, resDB);
                delete estadosUsuarios[telefono];
            } else if (textoNorm === '2' && esDisney) {
                estado.paso = 'CONFIRM_CODE_GENERATED';
                await mostrarMenu(telefono, estado);
            } else {
                await enviarMensaje(telefono, "Por favor digite bien la opcion.");
                await mostrarMenu(telefono, estado);
            }
            break;

        case 'CONFIRM_CODE_GENERATED':
            if (textoNorm === '1') {
                const tieneDisneyComprado = await verificarClienteEnDB(telefono, estado.plataformaSeleccionada, estado.tipoCompra);
                
                if (!tieneDisneyComprado) {
                    await enviarMensaje(telefono, "No encontramos ninguna suscripcion activa de Disney vinculada a tu numero de WhatsApp. Por favor, contacta a soporte si crees que es un error.");
                    delete estadosUsuarios[telefono];
                    return;
                }

                await enviarMensaje(telefono, "Verificamos tu cuenta con exito. Buscando tu codigo de acceso en el sistema, dame unos segundos...");
                try {
                    const obtenerCodDisney = require('./obtenerCodDisney');
                    const codigo = await obtenerCodDisney();
                    
                    if (codigo) {
                        await enviarMensaje(telefono, `Tu codigo de acceso para Disney es: *${codigo}*`);
                    } else {
                        await enviarMensaje(telefono, "No logre extraer ningun codigo reciente de la papelera. Por favor solicitalo de nuevo desde la app de Disney e intentalo otra vez.");
                    }
                } catch (err) {
                    console.error(err);
                    await enviarMensaje(telefono, "Ocurrio un error al intentar obtener tu codigo de forma automatica. Por favor contacta a un asesor.");
                }
                delete estadosUsuarios[telefono];
            } else if (textoNorm === '2') {
                await enviarMensaje(telefono, "Generalo para proseguir");
                await mostrarMenu(telefono, estado);
            } else {
                await enviarMensaje(telefono, "Por favor digite bien la opcion.");
                await mostrarMenu(telefono, estado);
            }
            break;
    }
}

async function mostrarMenu(telefono, estado) {
    let respuesta = "";
    switch (estado.paso) {
        case 'MAIN_MENU':
            respuesta = "Menu Principal:\n*1.* Planes y Precios\n*2.* Soporte";
            break;
        case 'SUPPORT_MENU':
            respuesta = "*Area de Soporte*\n\n¿Que tipo de producto adquiriste?\n*1.* Pantalla\n*2.* Cuenta completa\n\n*0.* Volver";
            break;
        case 'PLATFORMS_MENU':
            respuesta = `Selecciona la plataforma de tu *${estado.tipoCompra}*:\n\n`;
            estado.plataformasDisponibles.forEach((plat, index) => { 
                respuesta += `*${index + 1}.* ${plat}\n`; 
            });
            const numeroOtra = estado.plataformasDisponibles.indexOf("Plataforma") + 1;
            respuesta += `\n*NOTA:* si tu plataforma no esta la lista selecciona \n${numeroOtra}. Plataforma\n`;
            respuesta += "\n*0.* Volver";
            break;
        case 'ACTION_MENU':
            if (estado.plataformaSeleccionada.toLowerCase().includes('disney')) {
                respuesta = `Has seleccionado *${estado.plataformaSeleccionada}*.\n*1.* Contraseña nueva\n*2.* Código de acceso\n\n*0.* Volver`;
            } else {
                respuesta = `Has seleccionado *${estado.plataformaSeleccionada}*.\n*1.* Contraseña nueva\n\n*0.* Volver`;
            }
            break;
        case 'CONFIRM_CODE_GENERATED':
            respuesta = "Por favor confirme si ya genero el codigo de acceso de disney:\n1. Si\n2. No\n\n0. Volver";
            break;
    }
    await enviarMensaje(telefono, respuesta);
}

async function enviarMensaje(telefono, texto) {
    try {
        const urlMeta = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;
        const payload = {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: telefono,
            type: "text",
            text: { body: texto }
        };
        const configHeaders = {
            headers: {
                'Authorization': `Bearer ${whatsappToken}`,
                'Content-Type': 'application/json'
            }
        };

        await axios.post(urlMeta, payload, configHeaders);

        const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
        mensajesRecibidos.unshift({
            fecha: timestamp,
            telefono: telefono,
            texto: texto,
            esBot: true
        });
    } catch (err) {
        console.error(err.response?.data || err.message);
    }
}

async function obtenerRespuestaIA(telefono, textoMensaje) {
    if (!sesionesDeChatIA[telefono]) {
        sesionesDeChatIA[telefono] = modeloIA.startChat({ history: [] });
    }
    const chatSession = sesionesDeChatIA[telefono];
    const resultadoIA = await chatSession.sendMessage(textoMensaje);
    return resultadoIA.response.text();
}

async function consultarCredencialesDB(telefono, plataforma, tipoCompra) {
    try {
        let queryText = "";
        const telefonoLike = `%${telefono}%`;
        
        if (tipoCompra === 'Pantalla') {
            queryText = `
                SELECT 
                    c.correo, 
                    c.contrasena,
                    p.fecha_vencimiento,
                    p.nro_pantalla
                FROM medplay.pantallas p
                INNER JOIN medplay.cuentascompartidas c ON p.cuenta_id = c.id
                INNER JOIN medplay.plataformas pl ON c.plataforma_id = pl.id
                WHERE p.contacto LIKE ? AND pl.nombre = ?;
            `;
        } else if (tipoCompra === 'Cuenta completa') {
            queryText = `
                SELECT 
                    cc.correo, 
                    cc.contrasena,
                    cc.fecha_vencimiento
                FROM medplay.cuentascompletas cc
                INNER JOIN medplay.plataformas p ON cc.plataforma_id = p.id
                WHERE cc.contacto LIKE ? AND p.nombre = ?;
            `;
        } else {
            return "Tipo de compra no reconocido por el sistema.";
        }

        const values = [telefonoLike, plataforma];
        const [rows] = await pool.execute(queryText, values);
        
        if (rows.length > 0) {
            let mensajeRespuesta = `Registros encontrados para *${plataforma}*:\n\n`;

            rows.forEach((cuenta, index) => {
                let fechaFormateada = cuenta.fecha_vencimiento;
                if (fechaFormateada instanceof Date) {
                    fechaFormateada = fechaFormateada.toISOString().split('T')[0];
                }

                mensajeRespuesta += `*Cuenta ${index + 1}:*\n`;
                mensajeRespuesta += `*Correo:* ${cuenta.correo}\n`;
                mensajeRespuesta += `*Contraseña:* ${cuenta.contrasena}\n`;
                
                if (cuenta.nro_pantalla) {
                    mensajeRespuesta += `*Perfil/Pantalla:* ${cuenta.nro_pantalla}\n`;
                }
                
                mensajeRespuesta += `*Vencimiento:* ${fechaFormateada}\n\n`;
            });

            mensajeRespuesta += "*Recordatorio:* Recuerda realizar tu pago antes de la fecha de vencimiento para evitar interrupciones en tu servicio.";
            
            return mensajeRespuesta;
        } else {
            return "No estas registrado en el sistema con estos datos, por favor comunicate con soporte.";
        }
    } catch (err) {
        console.error(err);
        return "Ocurrio un error consultando la base de datos. Intenta mas tarde.";
    }
}

async function verificarClienteEnDB(telefono, plataforma, tipoCompra) {
    try {
        let queryText = "";
        const telefonoLike = `%${telefono}%`;
        
        if (tipoCompra === 'Pantalla') {
            queryText = `
                SELECT 1 FROM medplay.pantallas p
                INNER JOIN medplay.cuentascompartidas c ON p.cuenta_id = c.id
                INNER JOIN medplay.plataformas pl ON c.plataforma_id = pl.id
                WHERE p.contacto LIKE ? AND pl.nombre = ? LIMIT 1;
            `;
        } else if (tipoCompra === 'Cuenta completa') {
            queryText = `
                SELECT 1 FROM medplay.cuentascompletas cc
                INNER JOIN medplay.plataformas p ON cc.plataforma_id = p.id
                WHERE cc.contacto LIKE ? AND p.nombre = ? LIMIT 1;
            `;
        } else {
            return false;
        }

        const [rows] = await pool.execute(queryText, [telefonoLike, plataforma]);
        return rows.length > 0; 
    } catch (err) {
        console.error(err);
        return false;
    }
}

app.listen(port, () => {
    console.log(`Servidor funcionando en el puerto ${port}`);
});