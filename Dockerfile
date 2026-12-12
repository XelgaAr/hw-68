FROM node:lts
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund && mkdir data && chown node:node data
COPY . .
USER node
EXPOSE 3000
CMD ["node", "index.mjs"]
