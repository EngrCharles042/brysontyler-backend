const nowpayments = require("./nowpayments.provider");
const chain2pay = require("./chain2pay.provider");
const paxum = require("./paxum.provider");

/**
 * Supported payment providers.
 */
const providers = {
    nowpayments,
    chain2pay,
    paxum,
};

/**
 * Returns the requested payment provider.
 *
 * Example:
 * const provider = resolveProvider("chain2pay");
 */
exports.resolveProvider = (providerName = "chain2pay") => {

    const key = String(providerName).toLowerCase();

    const provider = providers[key];

    if (!provider) {
        throw new Error(
            `Unsupported payment provider: ${providerName}`
        );
    }

    return provider;
};

/**
 * Returns all available providers.
 */
exports.getProviders = () => {
    return Object.keys(providers);
};

/**
 * Checks if a provider exists.
 */
exports.hasProvider = (providerName) => {

    return Boolean(
        providers[String(providerName).toLowerCase()]
    );

};