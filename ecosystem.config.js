module.exports = {
  apps: [
    {
      name: 'happytrack',
      cwd: '/home/vegeta/happytrack',
      script: 'npm',
      args: 'start',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
