import React from 'react';
import Button from '@/components/ui/Button';
import Icon from '@/components/AppIcon';
import { tr, uiLocale, uiDir } from '@/lib/i18n/tr';

const PaymentActionButton = ({ 
  cartTotal = 0, 
  cartItems = [], 
  onInitiatePayment,
  disabled = false,
  className = ""
}) => {
  const formatPrice = (price) => {
    return new Intl.NumberFormat(uiLocale(), {
      style: 'currency',
      currency: 'ILS',
      minimumFractionDigits: 0
    })?.format(price);
  };

  const handlePaymentClick = () => {
    if (onInitiatePayment && cartItems?.length > 0 && cartTotal > 0) {
      const orderData = {
        items: cartItems,
        total: cartTotal,
        timestamp: new Date()?.toISOString(),
        orderNumber: `ORD-${Date.now()}`
      };
      onInitiatePayment(orderData);
    }
  };

  const isDisabled = disabled || cartItems?.length === 0 || cartTotal <= 0;
  const itemCount = cartItems?.reduce((count, item) => count + item?.quantity, 0);

  return (
    <div className={`space-y-3 ${className}`} dir={uiDir()}>
      {/* Order Summary */}
      {cartItems?.length > 0 && (
        <div className="bg-muted/30 rounded-kiosk p-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              {itemCount}{" "}{tr("פריטים בהזמנה")}
            </span>
            <span className="font-medium text-card-foreground">
              {formatPrice(cartTotal)}
            </span>
          </div>
        </div>
      )}
      {/* Payment Button */}
      <Button
        variant="default"
        size="xl"
        fullWidth
        disabled={isDisabled}
        className={`
          ${isDisabled 
            ? 'bg-muted text-muted-foreground cursor-not-allowed' 
            : 'bg-accent hover:bg-accent/90 text-accent-foreground animate-scale-touch shadow-kiosk hover:shadow-kiosk-lg'
          }
          touch-target transition-all duration-200 font-semibold text-lg
        `}
        iconName={isDisabled ? "ShoppingCart" : "CreditCard"}
        iconPosition="right"
        iconSize={20}
        onClick={handlePaymentClick}
      >
        {isDisabled ? (
          <span>{tr("הוסף פריטים להזמנה")}</span>
        ) : (
          <div className="flex items-center justify-between w-full">
            <span>{tr("המשך לתשלום")}</span>
            <span className="font-mono text-xl">
              {formatPrice(cartTotal)}
            </span>
          </div>
        )}
      </Button>
      {/* Payment Methods Info */}
      {!isDisabled && (
        <div className="flex items-center justify-center space-x-4 text-xs text-muted-foreground">
          <div className="flex items-center space-x-1">
            <Icon name="CreditCard" size={14} />
            <span>{tr("כרטיס אשראי")}</span>
          </div>
          <div className="flex items-center space-x-1">
            <Icon name="Smartphone" size={14} />
            <span>{tr("תשלום נייד")}</span>
          </div>
          <div className="flex items-center space-x-1">
            <Icon name="Banknote" size={14} />
            <span>{tr("מזומן")}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentActionButton;