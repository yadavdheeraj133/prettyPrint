const { redisClient } = require('../config/redis')

const getCache = async (key) => {
    const getData = await redisClient.get(key)
    if (getData) {
        const jsData = JSON.parse(getData)
        return jsData;
    } else {
        return null
    }
}

const setCache = async (key, data, ttl) => {
    const stringData = JSON.stringify(data);
    const setData = await redisClient.set(key, stringData,{
        EX: ttl,
    });
    return setData
}

const deleteCache = async (key) => {
    const deleteData = await redisClient.del(key)
    return deleteData
}


module.exports = {getCache, setCache, deleteCache}