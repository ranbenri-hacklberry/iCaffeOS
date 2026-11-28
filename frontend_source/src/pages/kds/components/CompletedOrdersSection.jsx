import React from 'react';
import OrderCard from '@/pages/kds/components/OrderCard';
import { tr } from '@/lib/i18n/tr';

const CompletedOrdersSection = ({ completedOrders = [], onMarkDelivered, onPaymentCollected }) => {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1">
        {completedOrders?.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-gray-500">{tr("אין הזמנות שהושלמו")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,310px)] auto-rows-[368px] gap-3.5 content-start justify-start overflow-auto pb-4">
            {completedOrders?.map((order) => (
              <div key={order?.id} className="flex-shrink-0">
                <OrderCard
                  order={order}
                  onOrderStatusUpdate={(orderId) => onMarkDelivered?.(orderId)}
                  onPaymentCollected={onPaymentCollected}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CompletedOrdersSection;