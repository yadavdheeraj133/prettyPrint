const isEmpty = (value) => {
   return value === undefined || value === null || value === ''
 }

const toBoolean = (value) => {
  if (value === "true" ) return true
  if (value === "false") return false
  return value
}

 module.exports = {isEmpty, toBoolean}