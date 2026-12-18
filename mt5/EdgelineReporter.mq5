//+------------------------------------------------------------------+
//| EdgelineReporter.mq5                                              |
//| Sends closed trades from this MT5 account to your Edgeline API.  |
//|                                                                    |
//| READ-ONLY: this add-on never opens, changes or closes positions.  |
//| You can leave MT5's "Algo Trading" button OFF and it still works. |
//|                                                                    |
//| Setup                                                              |
//|  1. Copy this file to MQL5/Experts (File > Open Data Folder),      |
//|     open it in MetaEditor and press Compile.                       |
//|  2. Tools > Options > Expert Advisors > "Allow WebRequest for      |
//|     listed URL" and add your API address, e.g.                    |
//|     https://edgeline-api.onrender.com                              |
//|  3. Drag EdgelineReporter onto any one chart. Set ApiUrl and       |
//|     IngestKey (from Edgeline > Accounts > Create MT5 add-on key).  |
//|                                                                    |
//| When it sends                                                      |
//|  - On start: every trade closed in the last LookbackDays.          |
//|  - Whenever a position closes.                                     |
//|  - Once a day at DailySyncTime (your computer's clock), as a       |
//|    catch-up in case anything was missed.                           |
//|  Re-sending is safe: Edgeline updates trades it already has.       |
//+------------------------------------------------------------------+
#property copyright "Edgeline"
#property version   "1.00"
#property strict

input string ApiUrl        = "http://localhost:4000";  // Edgeline API address (no trailing slash)
input string IngestKey     = "";                        // Key from Edgeline > Accounts
input int    LookbackDays  = 30;                        // Days of history sent on start and daily sync
input string DailySyncTime = "23:30";                   // Daily catch-up time, computer clock (HH:MM)
input int    BatchSize     = 200;                       // Trades per request

datetime g_lastDailySync = 0;   // date of the last daily sync
bool     g_pending       = false;
datetime g_pendingFrom   = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(IngestKey) < 10)
     {
      Alert("EdgelineReporter: set IngestKey (Edgeline > Accounts > Create MT5 add-on key).");
      return(INIT_PARAMETERS_INCORRECT);
     }
   EventSetTimer(60);
   SyncSince(TimeCurrent() - LookbackDays * 86400);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason) { EventKillTimer(); }

// Required for an Expert Advisor; nothing to do on ticks.
void OnTick() {}

//+------------------------------------------------------------------+
//| A position closed: send the last day's closed trades.             |
//+------------------------------------------------------------------+
void OnTradeTransaction(const MqlTradeTransaction &trans,
                        const MqlTradeRequest &request,
                        const MqlTradeResult &result)
  {
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD) return;
   if(!HistoryDealSelect(trans.deal)) return;
   ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
   if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_INOUT || entry == DEAL_ENTRY_OUT_BY)
      SyncSince(TimeCurrent() - 86400);
  }

//+------------------------------------------------------------------+
//| Every minute: retry failed sends, and run the daily catch-up.     |
//+------------------------------------------------------------------+
void OnTimer()
  {
   if(g_pending) SyncSince(g_pendingFrom);

   MqlDateTime now;
   TimeLocal(now);
   string hhmm = StringFormat("%02d:%02d", now.hour, now.min);
   datetime today = StringToTime(StringFormat("%04d.%02d.%02d", now.year, now.mon, now.day));
   if(hhmm == DailySyncTime && g_lastDailySync != today)
     {
      g_lastDailySync = today;
      SyncSince(TimeCurrent() - LookbackDays * 86400);
     }
  }

//+------------------------------------------------------------------+
//| Builds closed positions from deal history and sends them.         |
//+------------------------------------------------------------------+
void SyncSince(datetime from)
  {
   if(!HistorySelect(from - LookbackDays * 86400, TimeCurrent() + 86400))
     {
      MarkPending(from, "HistorySelect failed");
      return;
     }

   // Collect position ids that had a closing deal inside the window
   ulong ids[];
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT && entry != DEAL_ENTRY_OUT_BY) continue;
      if((datetime)HistoryDealGetInteger(deal, DEAL_TIME) < from) continue;
      ulong pos = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(pos > 0 && !Contains(ids, pos))
        {
         int n = ArraySize(ids);
         ArrayResize(ids, n + 1);
         ids[n] = pos;
        }
     }

   string items[];
   for(int i = 0; i < ArraySize(ids); i++)
     {
      string json;
      if(PositionJson(ids[i], json))
        {
         int n = ArraySize(items);
         ArrayResize(items, n + 1);
         items[n] = json;
        }
     }
   if(ArraySize(items) == 0) { g_pending = false; return; }

   for(int start = 0; start < ArraySize(items); start += BatchSize)
     {
      string body = "{\"serverUtcOffsetMinutes\":" + IntegerToString(ServerOffsetMinutes()) + ",\"trades\":[";
      int end = MathMin(start + BatchSize, ArraySize(items));
      for(int k = start; k < end; k++)
         body += (k > start ? "," : "") + items[k];
      body += "]}";
      if(!Post(body))
        {
         MarkPending(from, "send failed");
         return;
        }
     }
   g_pending = false;
   PrintFormat("EdgelineReporter: sent %d closed trades", ArraySize(items));
  }

//+------------------------------------------------------------------+
//| One closed position as JSON. False if it is still (partly) open.  |
//+------------------------------------------------------------------+
bool PositionJson(ulong positionId, string &json)
  {
   if(!HistorySelectByPosition(positionId)) return(false);

   double inVol = 0, outVol = 0, inValue = 0, outValue = 0;
   double profit = 0, commission = 0, swap = 0;
   datetime openTime = 0, closeTime = 0;
   string symbol = "", side = "";

   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      ulong d = HistoryDealGetTicket(i);
      ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(d, DEAL_ENTRY);
      ENUM_DEAL_TYPE  type  = (ENUM_DEAL_TYPE)HistoryDealGetInteger(d, DEAL_TYPE);
      double vol   = HistoryDealGetDouble(d, DEAL_VOLUME);
      double price = HistoryDealGetDouble(d, DEAL_PRICE);
      datetime t   = (datetime)HistoryDealGetInteger(d, DEAL_TIME);

      commission += HistoryDealGetDouble(d, DEAL_COMMISSION) + HistoryDealGetDouble(d, DEAL_FEE);
      swap       += HistoryDealGetDouble(d, DEAL_SWAP);
      profit     += HistoryDealGetDouble(d, DEAL_PROFIT);

      if(entry == DEAL_ENTRY_IN)
        {
         if(openTime == 0 || t < openTime) openTime = t;
         if(side == "") side = (type == DEAL_TYPE_BUY) ? "buy" : "sell";
         symbol = HistoryDealGetString(d, DEAL_SYMBOL);
         inVol += vol;
         inValue += vol * price;
        }
      else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY || entry == DEAL_ENTRY_INOUT)
        {
         if(t > closeTime) closeTime = t;
         outVol += vol;
         outValue += vol * price;
        }
     }

   if(side != "buy" && side != "sell") return(false);       // balance, credit, etc.
   if(inVol <= 0 || outVol + 1e-8 < inVol) return(false);   // still open
   if(closeTime == 0) return(false);

   json = StringFormat(
      "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"side\":\"%s\",\"volume\":%.2f,"
      "\"openTime\":\"%s\",\"closeTime\":\"%s\",\"openPrice\":%.5f,\"closePrice\":%.5f,"
      "\"commission\":%.2f,\"swap\":%.2f,\"profit\":%.2f}",
      positionId, JsonEscape(symbol), side, inVol,
      TimeToString(openTime, TIME_DATE | TIME_SECONDS), TimeToString(closeTime, TIME_DATE | TIME_SECONDS),
      inValue / inVol, outValue / outVol, commission, swap, profit);
   return(true);
  }

//+------------------------------------------------------------------+
bool Post(const string body)
  {
   char data[], result[];
   string resultHeaders;
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, len - 1); // drop the trailing null
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + IngestKey + "\r\n";
   ResetLastError();
   int status = WebRequest("POST", ApiUrl + "/ingest/trades", headers, 15000, data, result, resultHeaders);
   if(status == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         Print("EdgelineReporter: add ", ApiUrl, " under Tools > Options > Expert Advisors > Allow WebRequest.");
      else
         PrintFormat("EdgelineReporter: WebRequest error %d", err);
      return(false);
     }
   if(status < 200 || status >= 300)
     {
      PrintFormat("EdgelineReporter: API returned %d: %s", status, CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
      // 4xx (bad key, bad data) won't fix itself by retrying; 5xx and timeouts will be retried
      return(status >= 400 && status < 500);
     }
   return(true);
  }

// Server clock offset from UTC in minutes, rounded to 15 min.
int ServerOffsetMinutes()
  {
   long diff = (long)(TimeTradeServer() - TimeGMT());
   return((int)(MathRound(diff / 900.0) * 15));
  }

void MarkPending(datetime from, string why)
  {
   if(!g_pending || from < g_pendingFrom) g_pendingFrom = from;
   g_pending = true;
   Print("EdgelineReporter: ", why, "; will retry in a minute.");
  }

bool Contains(const ulong &arr[], ulong v)
  {
   for(int i = 0; i < ArraySize(arr); i++) if(arr[i] == v) return(true);
   return(false);
  }

string JsonEscape(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return(s);
  }
//+------------------------------------------------------------------+
