# Surgical Inventory Valuation Web App

A standalone web application that provides instant market valuations for surgical products based on real-time pricing data from medical equipment suppliers.

## Features

- **Real-time Market Analysis**: Searches major surgical equipment suppliers (synergysurgical.com, westcmr.com) for current pricing
- **AI-Powered Insights**: Uses OpenAI GPT-4 to provide detailed valuation analysis and recommendations
- **Comprehensive Statistics**: Shows average, minimum, maximum prices and total listings found
- **User-Friendly Interface**: Clean, modern web interface accessible from any device

## How It Works

1. User enters product information (name, description, manufacturer)
2. App searches medical equipment supplier websites for pricing data
3. Pricing statistics are calculated (average, min, max, total listings)
4. OpenAI analyzes the data and provides professional valuation insights
5. Results are displayed with pricing statistics and AI-generated recommendations

## Setup Instructions

### Prerequisites

- Python 3.8 or higher
- SerpAPI account (for Google search): https://serpapi.com/
- OpenAI API key: https://platform.openai.com/

### Installation

1. Clone or download this directory

2. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```

3. Set up environment variables:
   ```bash
   # Windows
   set SERP_API_KEY=your_serpapi_key_here
   set OPENAI_API_KEY=your_openai_key_here

   # Linux/Mac
   export SERP_API_KEY=your_serpapi_key_here
   export OPENAI_API_KEY=your_openai_key_here
   ```

4. Run the application:
   ```bash
   python app.py
   ```

5. Open your browser and navigate to:
   ```
   http://localhost:5000
   ```

## Deployment

### Deploy to Production

For production deployment, you can use services like:

- **Heroku**: Easy deployment with git push
- **AWS Elastic Beanstalk**: Scalable hosting
- **Google Cloud Run**: Serverless container deployment
- **DigitalOcean App Platform**: Simple deployment

### Example: Deploy to Heroku

1. Install Heroku CLI and login:
   ```bash
   heroku login
   ```

2. Create a new Heroku app:
   ```bash
   heroku create your-app-name
   ```

3. Set environment variables:
   ```bash
   heroku config:set SERP_API_KEY=your_serpapi_key
   heroku config:set OPENAI_API_KEY=your_openai_key
   ```

4. Create a Procfile:
   ```bash
   echo "web: gunicorn app:app" > Procfile
   ```

5. Deploy:
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git push heroku main
   ```

## API Endpoints

### `GET /`
Displays the main valuation form interface

### `POST /valuation`
Processes valuation requests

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

**Error Response:**
```json
{
  "error": "Error message"
}
```

## Configuration

The app uses the following environment variables:

- `SERP_API_KEY`: Your SerpAPI key for Google search functionality
- `OPENAI_API_KEY`: Your OpenAI API key for AI analysis

## Cost Considerations

- **SerpAPI**: Free tier includes 100 searches/month. Paid plans start at $50/month.
- **OpenAI API**: GPT-4 costs approximately $0.03 per 1K input tokens and $0.06 per 1K output tokens.

For a typical valuation (estimated 500 tokens in + 300 tokens out), cost is roughly $0.03 per valuation.

## Security Notes

- Never commit API keys to version control
- Use environment variables for all sensitive configuration
- For production, consider implementing rate limiting
- Add user authentication if limiting access to specific users
- Use HTTPS in production (handled automatically by most hosting platforms)

## Customization

### Modify Search Sources

Edit `app.py` line 53 to change which websites are searched:

```python
search_query += " site:yoursite1.com OR site:yoursite2.com"
```

### Adjust AI Analysis

Modify the prompt in `app.py` starting at line 84 to customize the analysis format and content.

### Change Styling

Edit `templates/index.html` to customize the user interface appearance.

## Troubleshooting

**"No pricing data found"**
- The product name may be too generic or specific
- Try adjusting the product name or adding more description
- Check if the source websites have listings for this product

**API Key Errors**
- Verify environment variables are set correctly
- Check that API keys are active and have sufficient credits

**Timeout Errors**
- Increase timeout values in `app.py` (default: 30 seconds)
- Check internet connection
- Verify API services are operational

## License

This is a derivative work based on code from the SurgicalBay project.

## Support

For issues or questions, please refer to the original repository documentation.
