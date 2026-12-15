import { createContext, useContext } from 'react';

/**
 * Set by WaiterApp around the POS (MenuOrderingInterface). null everywhere else, so the POS behaves exactly
 * as before outside waiter/host table mode.
 *   { table: {id, code, roomName}, exitToMap(), onOrderSent({orderId, orderNumber, isPaid, isEdit}) }
 */
const WaiterSessionContext = createContext(null);
export const WaiterSessionProvider = WaiterSessionContext.Provider;
export const useWaiterSession = () => useContext(WaiterSessionContext);
export default WaiterSessionContext;
