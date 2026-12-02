import { DailyStatement } from '../veg/VegDailyStatement.jsx';
import React from 'react';
import { useLocation } from 'react-router-dom';
import { ItemList, PartyList, PartyDetail, Rates, Settings } from '../veg/VegMasters.jsx';
import { TransportList, PattiList, PattiForm, PattiDetail, Quality, BuyDeliverForm } from '../veg/VegPurchase.jsx';
import { LoadList, LoadForm, SalesEntry, FarmerPatti } from '../veg/VegLoads.jsx';
import { ChangeRequests } from '../veg/VegChanges.jsx';
import { DaySalesEntry, RateFixing, CreditBill } from '../veg/VegDaySheet.jsx';
import { RetailBill, OrderBill } from '../veg/VegRetail.jsx';
import { ArrivalEntryForm, ArrivalRegister, ArrivalBilling, RecentArrivals } from '../veg/VegArrivalEntry.jsx';
import { LoadInvoices, LoadInvoiceDetail, LoadStock, StockBalance } from '../veg/VegLoadInvoice.jsx';
import { Stock, BatchDetail, Wastage, DayEnd, LeftoverStock, Trays } from '../veg/VegStock.jsx';
import { InvoiceForm, InvoiceList, InvoiceDetail, DistributionForm, DistributionList, DistributionDetail, ReturnForm, ReturnList, ReturnDetail } from '../veg/VegSelling.jsx';
import { Payments, FarmerPayments, Dues, FarmerDues, Expenses } from '../veg/VegMoney.jsx';
import { VehicleRent } from '../veg/VegVehicleRent.jsx';
import { VegReports, VegDashboard } from '../veg/VegReports.jsx';
import { PendingPattis } from '../veg/VegPendingPattis.jsx';
import { may } from '../finance/ui.jsx';
import { VEG_REPORTS } from '../veg/veg.js';
import { setFinLang } from '../finance/i18n.js';

// The Vegetables wholesale business. One lazily-loaded page that shows the screen for the path. Self-contained: it uses /api/veg only,
// and nothing of Finance or Chit (it borrows the Finance screens' table and layout pieces, not their data).
const EXACT = {
  '/veg/load-invoices': LoadInvoices, '/veg/load-stock': LoadStock, '/veg/stock-balance': StockBalance, '/veg/arrival-entry': ArrivalEntryForm, '/veg/arrival-register': ArrivalRegister, '/veg/recent-arrivals': RecentArrivals, '/veg/arrival-billing': ArrivalBilling, '/veg/change-requests': ChangeRequests,
  '/veg/loads': LoadList, '/veg/loads/new': LoadForm, '/veg/sales-entry': DaySalesEntry, '/veg/sales-from-load': SalesEntry, '/veg/rate-fixing': RateFixing, '/veg/credit-bill': CreditBill, '/veg/retail-bill': RetailBill, '/veg/order-bill': OrderBill, '/veg/farmer-patti': FarmerPatti, '/veg/pending-pattis': PendingPattis, '/veg/pattis': PattiList, '/veg/pattis/new': PattiForm, '/veg/buy-deliver': BuyDeliverForm, '/veg/transport': TransportList, '/veg/quality': Quality, '/veg/stock': Stock, '/veg/wastage': Wastage,
  '/veg/dayend': DayEnd, '/veg/leftover': LeftoverStock, '/veg/trays': Trays, '/veg/distribution': DistributionList, '/veg/distribution/new': DistributionForm, '/veg/invoices': InvoiceList,
  '/veg/invoices/new': InvoiceForm, '/veg/returns': ReturnList, '/veg/returns/new': ReturnForm, '/veg/payments': Payments, '/veg/farmer-payments': FarmerPayments, '/veg/dues': Dues, '/veg/farmer-dues': FarmerDues, '/veg/expenses': Expenses, '/veg/vehicle-rent': VehicleRent,
  '/veg/rates': Rates, '/veg/items': ItemList, '/veg/settings': Settings
};
const UNDER = [[/^\/veg\/load-invoices\//, LoadInvoiceDetail], [/^\/veg\/pattis\/[^/]+\/edit$/, PattiForm], [/^\/veg\/pattis\//, PattiDetail], [/^\/veg\/stock\//, BatchDetail], [/^\/veg\/distribution\//, DistributionDetail],
  [/^\/veg\/invoices\//, InvoiceDetail], [/^\/veg\/returns\//, ReturnDetail], [/^\/veg\/parties\//, PartyDetail]];

export default function Vegetables({ ctx }) {
  setFinLang(ctx.lang);   // the shared table pieces read the language through T()
  const p = useLocation().pathname.replace(/\/+$/, '');
  const Screen = EXACT[p] || (UNDER.find(([re]) => re.test(p)) || [])[1];
  let screen;
  if (Screen) screen = <Screen ctx={ctx} />;
  else if (p === '/veg/customers') screen = <PartyList key="c" ctx={ctx} kinds={['customer']} />;
  else if (p === '/veg/farmers') screen = <PartyList key="f" ctx={ctx} kinds={['supplier']} />;
  else if (p === '/veg/vendors') screen = <PartyList key="v" ctx={ctx} kinds={['transport']} />;
  else if (['/veg/farmer-status', '/veg/vyapari-status', '/veg/vyapari-daily', '/veg/all-pattis', '/veg/owner-sales', '/veg/load-invoice-report', '/veg/arrival-report', '/veg/rate-fixing-report', '/veg/order-bills-report', '/veg/retail-bills-report', '/veg/retail-bills-list'].includes(p)) screen = may(ctx, ...VEG_REPORTS) || (p === '/veg/load-invoice-report' && may(ctx, 'vegdesk')) ? <VegReports key={p} ctx={ctx} fixed={{ '/veg/farmer-status': 'farmerstatus', '/veg/vyapari-status': 'vyaparistatus', '/veg/vyapari-daily': 'vyaparidaily', '/veg/all-pattis': 'allpattis', '/veg/owner-sales': 'ownersales', '/veg/load-invoice-report': 'loadinvoices', '/veg/arrival-report': 'arrivalorder', '/veg/rate-fixing-report': 'ratefixing', '/veg/order-bills-report': 'orderbillsdaily', '/veg/retail-bills-report': 'retailbillsdaily', '/veg/retail-bills-list': 'retailbilllist' }[p]} /> : <p className="note">{ctx.L('This needs the Vegetables: reports permission.', 'இதற்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/customer-statement') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="customerstatement" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/daily-summary') screen = may(ctx, ...VEG_REPORTS) ? <DailyStatement ctx={ctx} /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/split-pattis') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="splitpattis" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;   // Split Patti, day by day
  else if (p === '/veg/farmer-summary') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="farmersummary" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு காய்கறி அறிக்கை அனுமதி தேவை.')}</p>;
  else if (p === '/veg/farmer-statement') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="farmerstatement" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/credit-stopped') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="stoppedbuying" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/collection-report') screen = may(ctx, ...VEG_REPORTS) ? <VegReports key={p} ctx={ctx} fixed="receipts" /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else if (p === '/veg/reports') screen = may(ctx, ...VEG_REPORTS) ? <VegReports ctx={ctx} /> : <p className="note">{ctx.L('Reports need the Vegetables: reports permission.', 'அறிக்கைகளுக்கு அனுமதி தேவை.')}</p>;
  else screen = <VegDashboard ctx={ctx} />;
  return <div className="fin veg varr-big">{screen}</div>;   // every Vegetables page: the small table text at 14px (styles: .varr-big)
}
