module Main where

import Data.Eq (class Eq, class Eq1, eq)

class Label a where
  label :: a -> String

data Color = Red | Green | Blue
  derive (Eq)

instance Label Color where
  label Red = "Red"
  label Green = "Green"
  label Blue = "Blue"

data Box a = Box a
  derive (Eq1)

derive instance Eq a => Eq (Box a)

checkColor :: Boolean
checkColor = eq Red Red

checkBox :: Boolean
checkBox = eq (Box 1) (Box 1)

checkLabel :: String
checkLabel = label Green
