import React, { useState, useEffect } from 'react';
import FingerprintJS from '@fingerprintjs/fingerprintjs';
import { API_URL } from '../config';
import { 
  Typography, 
  Grid, 
  Card, 
  CardActionArea, 
  CardContent, 
  CircularProgress, 
  Alert, 
  Box,
  Snackbar 
} from '@mui/material';
import { LaptopChromebook, Window, Apple } from '@mui/icons-material';

const VotePage = () => {
  const [fp, setFp] = useState(null);
  const [status, setStatus] = useState("idle"); // idle, loading, success, error
  const [openSnackbar, setOpenSnackbar] = useState(false);

  useEffect(() => {
    const loadFp = async () => {
      const agent = await FingerprintJS.load();
      const result = await agent.get();
      setFp(result.visitorId);
    };
    loadFp();
  }, []);

  const castVote = async (os) => {
    if (!fp) return;
    setStatus("loading");

    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ os: os, deviceId: fp })
      });
      
      if (res.ok) {
        setStatus("success");
        setOpenSnackbar(true);
      } else {
        setStatus("error");
      }
    } catch (e) {
      setStatus("error");
    }
  };

  const handleCloseSnackbar = () => {
    setOpenSnackbar(false);
    setStatus("idle"); // Reset to allow more votes or keep users on success page if desired
  };

  const OptionCard = ({ label, icon, os }) => (
    <Grid item xs={12} sm={4}>
      <Card 
        sx={{ 
          height: '100%', 
          display: 'flex', 
          flexDirection: 'column',
          transition: 'transform 0.2s',
          '&:hover': {
            transform: 'scale(1.05)',
            boxShadow: 6
          }
        }}
      >
        <CardActionArea 
          onClick={() => castVote(os)} 
          disabled={!fp || status === "loading"}
          sx={{ flexGrow: 1, p: 4, textAlign: 'center' }}
        >
          <Box sx={{ mb: 2 }}>
            {icon}
          </Box>
          <Typography variant="h5" component="div">
            {label}
          </Typography>
        </CardActionArea>
      </Card>
    </Grid>
  );

  return (
    <Box sx={{ flexGrow: 1, textAlign: 'center' }}>
      <Typography variant="h3" component="h1" gutterBottom sx={{ mb: 6 }}>
        Vote for your favorite OS
      </Typography>

      {status === "loading" && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 4 }}>
          <CircularProgress />
        </Box>
      )}

      {status === "error" && (
        <Alert severity="error" sx={{ mb: 4 }}>
          Something went wrong. Please try again.
        </Alert>
      )}

      <Grid container spacing={4} justifyContent="center">
        <OptionCard 
          label="Linux" 
          os="Linux" 
          icon={<LaptopChromebook sx={{ fontSize: 60, color: '#fca311' }} />} 
        />
        <OptionCard 
          label="Windows" 
          os="Windows" 
          icon={<Window sx={{ fontSize: 60, color: '#00a8e8' }} />} 
        />
        <OptionCard 
          label="Mac" 
          os="Mac" 
          icon={<Apple sx={{ fontSize: 60, color: '#e5e5e5' }} />} 
        />
      </Grid>

      <Box sx={{ mt: 8 }}>
        <Typography variant="caption" color="text.secondary">
          Device ID: {fp || 'Loading...'}
        </Typography>
      </Box>

      <Snackbar open={openSnackbar} autoHideDuration={6000} onClose={handleCloseSnackbar}>
        <Alert onClose={handleCloseSnackbar} severity="success" sx={{ width: '100%' }}>
          Thank you! Your vote has been recorded.
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default VotePage;
