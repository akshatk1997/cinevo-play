declare module 'mqtt/dist/mqtt.esm.js' {
  const mqtt: {
    connect(url: string, opts?: Record<string, unknown>): unknown;
  };
  export default mqtt;
}
