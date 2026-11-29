import React from 'react';
import OrderCard from '@/pages/kds/components/OrderCard';
import { tr } from '@/lib/i18n/tr';
import '@/pages/kds/kds-ticket-grid.css';

const CompletedOrdersSection = ({ completedOrders = [], onMarkDelivered, onPaymentCollected }) => {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1">
        {completedOrders?.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-gray-500">{tr("אין הזמנות שהושלמו")}</p>
          </div>
        ) : (
          <div className="kds-ticket-scroll overflow-auto pb-4 h-full min-h-0">
            <div className="kds-ticket-grid">
            {completedOrders?.map((order) => (
              <div key={order?.id} className="flex-shrink-0 kds-card-item">
                <OrderCard
                  order={order}
                  onOrderStatusUpdate={(orderId) => onMarkDelivered?.(orderId)}
                  onPaymentCollected={onPaymentCollected}
                />
              </div>
            ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CompletedOrdersSection;