FROM mcr.microsoft.com/playwright:v1.66.0-noble

WORKDIR /runner
RUN npm install --ignore-scripts --save-exact @playwright/test@1.66.0
COPY playwright.config.cjs ./
USER pwuser
