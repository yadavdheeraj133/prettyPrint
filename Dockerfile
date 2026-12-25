FROM node:22-slim

RUN apt-get update && apt-get install -y ghostscript imagemagick && rm -rf /var/lib/apt/lists/*

RUN ln -s /usr/bin/convert /usr/local/bin/magick

RUN sed -i 's/rights="none" pattern="PDF"/rights="read|write" pattern="PDF"/' /etc/ImageMagick-6/policy.xml

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .

RUN mkdir -p backend/src/uploads

EXPOSE 8000

CMD ["npm", "run", "start:prod"]