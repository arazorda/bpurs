module Types where

newtype Age = Age Int

mkAge :: Int -> Age
mkAge = Age
