//* 1) importar axios
import axios from "axios";

//* 2) crear nuestra instancia de axios
const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// 🔄 Interceptor de request — inserta el token si existe
axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Mensajes amigables para el usuario según el código HTTP (sin mostrar el código)
const FRIENDLY_MESSAGES = {
  400: "Revisa los datos ingresados e inténtalo de nuevo.",
  401: "Correo o contraseña incorrectos.",
  403: "No tienes permiso para realizar esta acción.",
  404: "No encontramos lo que buscabas.",
  409: "Este correo ya está registrado. Inicia sesión o usa otro correo.",
  429: "Demasiados intentos. Espera un momento e inténtalo de nuevo.",
};

// 🛑 Interceptor de response — convierte el error en un mensaje listo para mostrar
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;

    let message;
    if (!error.response) {
      message = "No se pudo conectar con el servidor. Revisa tu conexión.";
    } else if (FRIENDLY_MESSAGES[status]) {
      message = FRIENDLY_MESSAGES[status];
    } else if (status >= 500) {
      message = "Algo salió mal de nuestro lado. Inténtalo más tarde.";
    } else {
      message = error.response.data?.error || "Ocurrió un error inesperado.";
    }

    // Solo en desarrollo dejamos el detalle técnico en la consola
    if (import.meta.env.DEV) {
      console.debug(`[API] ${error.config?.method?.toUpperCase()} ${error.config?.url} → ${status ?? "sin respuesta"}`);
    }

    const friendlyError = new Error(message);
    friendlyError.status = status;
    return Promise.reject(friendlyError);
  }
);

export default axiosInstance;
