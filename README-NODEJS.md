# Surgical Inventory Valuation Web App (Node.js)

A standalone web application built with Node.js and Express that provides instant market valuations for surgical products based on real-time pricing data from medical equipment suppliers.

## 🚀 Live Demo

**Public URL:** https://valuation.cidrum.com
**Local URL:** http://localhost:3001

## ✨ Features

- **Real-time Market Analysis**: Searches major surgical equipment suppliers (synergysurgical.com, westcmr.com) for current pricing
- **AI-Powered Insights**: Uses OpenAI GPT-4 to provide detailed valuation analysis and recommendations
- **Comprehensive Statistics**: Shows average, minimum, maximum prices and total listings found
- **Beautiful UI**: Modern, responsive gradient design accessible from any device
- **Cloudflare Tunnel**: Securely exposed to the internet via Cloudflare with automatic HTTPS

## 📋 Prerequisites

- Node.js 14+ installed
- SerpAPI account: https://serpapi.com/
- OpenAI API key: https://platform.openai.com/
- Cloudflare account (for public access)

## 🔧 Installation & Setup

All dependencies are already installed and the app is configured with your API keys.

### Quick Start

**Option 1: Use the startup script (Recommended)**
```batch
start.bat
```
This will open two windows - one for the Node.js server and one for the Cloudflare tunnel.

**Option 2: Manual startup**
```bash
# Terminal 1: Start the Node.js server
npm start

# Terminal 2: Start the Cloudflare tunnel
cloudflared.exe tunnel --config config.yml run surgical-valuation
```

## 🌐 Access the Application

- **Public (Internet)**: https://valuation.cidrum.com
- **Local (This Computer)**: http://localhost:3001

## 📁 Project Structure

```
surgical-valuation-app/
├── server.js              # Main Node.js/Express server
├── package.json           # Node.js dependencies
├── .env                   # Environment variables (API keys)
├── config.yml             # Cloudflare tunnel configuration
├── cloudflared.exe        # Cloudflare tunnel client
├── start.bat             # Windows startup script
├── public/
│   └── index.html        # Frontend UI
└── node_modules/         # Installed dependencies
```

## 🔑 API Keys Configuration

Your API keys should be configured in `.env` file:
- **SERP_API_KEY**: Get from https://serpapi.com/
- **OPENAI_API_KEY**: Get from https://platform.openai.com/

Copy `.env.example` to `.env` and add your keys.

## 🛠️ Technology Stack

- **Backend**: Node.js with Express
- **HTTP Client**: Axios
- **APIs**:
  - SerpAPI (Google Search)
  - OpenAI GPT-4
- **Tunnel**: Cloudflare Tunnel
- **Frontend**: Vanilla JavaScript, CSS3

## 📊 API Endpoints

### `GET /`
Main application interface

### `POST /valuation`
Process valuation requests

**Request Body:**
```json
{
  "product_name": "Product name (required)",
  "description": "Product description (optional)",
  "manufacturer": "Manufacturer name (optional)"
}
```

**Success Response:**
```json
{
  "success": true,
  "product_name": "Product Name",
  "pricing_data": {
    "average": 1250.00,
    "min": 950.00,
    "max": 1500.00,
    "total_listings": 5,
    "individual_prices": [950.00, 1100.00, 1250.00, 1400.00, 1500.00]
  },
  "analysis": "AI-generated valuation analysis..."
}
```

## 💰 Cost Considerations

- **SerpAPI**: Free tier includes 100 searches/month
- **OpenAI GPT-4**: ~$0.03 per valuation request
- **Cloudflare Tunnel**: Free

## 🔒 Security

- API keys stored in `.env` file (not committed to git)
- HTTPS automatically provided by Cloudflare
- Cloudflare tunnel secured with credentials

## 🐛 Troubleshooting

**Port 3001 already in use:**
```bash
# Find and kill the process using port 3001
netstat -ano | findstr :3001
taskkill /PID <PID> /F
```

**Tunnel not connecting:**
```bash
# Check tunnel status
cloudflared.exe tunnel info surgical-valuation

# Restart tunnel
cloudflared.exe tunnel --config config.yml run surgical-valuation
```

**"No pricing data found" error:**
- Product name may be too generic or specific
- Try adjusting the product name or adding more description
- Verify the source websites have listings for this product

## 📝 Customization

### Change Search Sources
Edit `server.js` line 33:
```javascript
searchQuery += ' site:yoursite1.com OR site:yoursite2.com';
```

### Modify AI Analysis
Edit the prompt in `server.js` starting at line 105.

### Update Styling
Edit `public/index.html` to customize the UI.

### Change Domain
1. Update `config.yml` with new hostname
2. Run: `cloudflared.exe tunnel route dns surgical-valuation your-domain.com`

## 🔄 Updates & Maintenance

**Update Node.js dependencies:**
```bash
npm update
```

**Update Cloudflared:**
Download latest from: https://github.com/cloudflare/cloudflared/releases

## 🎯 How It Works

1. User enters product information (name, description, manufacturer)
2. Backend searches medical equipment supplier websites using SerpAPI
3. Pricing statistics are calculated (average, min, max, total listings)
4. OpenAI GPT-4 analyzes the data and provides valuation insights
5. Results displayed with pricing stats and AI-generated recommendations
6. Accessible locally and publicly via Cloudflare Tunnel

## 📞 Support

For issues or questions:
- Check server logs in the terminal windows
- Review Cloudflare Tunnel logs
- Verify API keys are valid and have credits

## 🏆 Next Steps

To make the tunnel permanent (runs on startup):
1. Install as Windows service:
   ```bash
   cloudflared.exe service install
   ```
2. Or create a scheduled task to run `start.bat` at login

## ✅ Current Status

- ✅ Node.js server running on port 3001
- ✅ Cloudflare tunnel established
- ✅ Public URL: https://valuation.cidrum.com
- ✅ DNS configured (valuation.cidrum.com → Cloudflare tunnel)
- ✅ HTTPS enabled automatically
- ✅ API keys configured
- ✅ Ready for production use!

---

**Created:** October 7, 2025
**Version:** 1.0.0
**Status:** Live & Operational 🟢
