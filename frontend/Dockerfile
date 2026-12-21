# Desarrollo (Vite). La imagen de producción con nginx llega en la fase 10.
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npm", "run", "dev"]
