const config = {
    type: "app",
    name: "OCBA Move TEI",
    pluginType: "CAPTURE",
    entryPoints: {
        plugin: "./src/plugin/Plugin.tsx",
    },
    direction: "auto",
    dataStoreNamespace: process.env.DHIS2_APP_DATASTORE_NAMESPACE,
};

module.exports = config;
